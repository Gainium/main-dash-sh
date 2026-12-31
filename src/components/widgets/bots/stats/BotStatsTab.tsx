/**
 * "Stats" tab of the bot details drawer — the redesign's replacement for
 * legacy main-dash's full-width "Bot Statistics" widget on the bot page
 * (`components/dcabot/components/botStats.tsx`).
 *
 * Everything legacy split across its own Overview / Stats switcher — grade,
 * KPIs and donuts, then the metric cards — in ONE scroll, rendered with the
 * redesign's backtest-results templates so a live bot and a backtest of the
 * same strategy read the same.
 *
 * Data: `useBotFullStats`. The drawer's bot normally comes from the list
 * query, whose fragment strips `stats` to a chart-only slice, so the full
 * block is fetched for this one bot when the tab is opened, and overlaid by
 * socket-pushed stats when the bot recomputes.
 */

import type { PeriodValue } from '@/components/ui/PeriodDatePicker';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { useBotFullStats } from '@/hooks/useBotFullStats';
import { useBotPairStats } from '@/hooks/useBotPairStats';
import { useBotWindowStats } from '@/hooks/useBotWindowStats';
import { cn } from '@/lib/utils';
import { useShareContext } from '@/hooks/useShareContext';
import type { BotSymbolsStats, BotTypesEnum } from '@/types';
import { useMemo, useState, type FC } from 'react';

import { DrawerSection } from '../drawer/DrawerSection';

import { BotStatsBreakdown } from './BotStatsBreakdown';
import { BotStatsOverview } from './BotStatsOverview';
import { BotPairStatsTable } from './BotPairStatsTable';
import { BotTradingCostsPanel } from './BotTradingCostsPanel';
import { StatsPeriodControl } from './StatsPeriodControl';
import {
  buildBotStatsBreakdown,
  buildBotStatsHeadline,
  type BotStatsSourceBot,
} from './botStatsViewModel';
import {
  buildPairStatsRows,
  buildPairStatsRowsFromSymbolStats,
} from './pairStatsViewModel';
import {
  rangeBreakdown,
  rangeHeadline,
  sinceLabel,
  windowBreakdown,
  windowHeadline,
  windowTooltip,
  type StatsWindow,
} from './botWindowStatsViewModel';
import {
  elapsedDays,
  periodBounds,
  type StatsPeriod,
} from './statsPeriod';

export interface BotStatsTabProps {
  botId: string;
  botType: BotTypesEnum;
  /** The drawer's bot — supplies profit / avg-daily / open-P&L / settings. */
  bot: BotStatsSourceBot & {
    stats?: unknown;
    symbolStats?: unknown;
  };
  /** False while the tab is not the active one — gates the fetch. */
  active?: boolean;
}

const StatsSkeleton: FC = () => (
  <div className="flex flex-col gap-md">
    <div className="flex flex-wrap gap-sm">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-[68px] flex-1 min-w-[130px] rounded-xl" />
      ))}
    </div>
    <Skeleton className="h-[240px] w-full rounded-xl" />
  </div>
);

/** Epoch ms of the bot's creation, null when the bot does not carry it. */
const createdOf = (bot: BotStatsSourceBot): number | null => {
  const ms = Number(bot.createdAt) || Date.parse(bot.created ?? '');
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

export const BotStatsTab: FC<BotStatsTabProps> = ({
  botId,
  botType,
  bot,
  active = true,
}) => {
  // Share-link visitors read the same stats without a token.
  const { shareId } = useShareContext();

  const { stats, symbolStats, isLoading, isError } = useBotFullStats({
    botId,
    type: botType,
    shareId: shareId ?? null,
    enabled: active,
    existing: bot.stats as Parameters<typeof buildBotStatsHeadline>[0] | undefined,
    existingSymbolStats: bot.symbolStats as BotSymbolsStats[] | undefined,
  });

  // Lifetime / since-last-change, folded from the deals. Only a bot whose
  // stats were reset by a settings change has two windows to choose from.
  const { data: windows, failed: windowsFailed } = useBotWindowStats({
    botId,
    type: botType,
    shareId: shareId ?? null,
    enabled: active,
  });
  const resetAt = windows?.sinceChange ? windows.resetStatsAfter : null;
  // One period for the whole tab. An older server knows none: it keeps the
  // two-way toggle, and the pair table its own range.
  const [period, setPeriod] = useState<StatsPeriod>({ kind: 'lifetime' });
  const hasPeriods = windows !== undefined && windows.range !== undefined;
  const timeZone = useAccountTimeZone();
  const created = createdOf(bot);
  const bounds = useMemo(
    () => periodBounds(period, timeZone),
    [period, timeZone]
  );
  const { data: ranged, failed: rangeFailed } = useBotWindowStats({
    botId,
    type: botType,
    shareId: shareId ?? null,
    from: bounds?.from,
    to: bounds?.to,
    enabled: active && hasPeriods && bounds !== null,
  });
  const rangeStats = bounds ? ranged?.range : undefined;
  const past = bounds !== null && bounds.to < Date.now();

  const statsWindow: StatsWindow = period.kind === 'since' ? 'since' : 'lifetime';
  const windowStats = resetAt
    ? statsWindow === 'lifetime'
      ? windows?.lifetime
      : windows?.sinceChange
    : null;
  const open = Math.max((bot.dealsInBot?.active ?? 0) | 0, 0);

  const headline = useMemo(() => {
    if (!stats) return null;
    const base = buildBotStatsHeadline(stats, bot);
    if (bounds && rangeStats) {
      return rangeHeadline(base, rangeStats, {
        days: elapsedDays(bounds, created, Date.now()),
        current: !past,
      });
    }
    return windowStats ? windowHeadline(base, windowStats, statsWindow) : base;
  }, [stats, bot, windowStats, statsWindow, bounds, rangeStats, created, past]);
  const breakdown = useMemo(() => {
    if (!stats) return null;
    const base = buildBotStatsBreakdown(stats, bot);
    if (bounds && rangeStats) {
      return rangeBreakdown(base, rangeStats, {
        days: elapsedDays(bounds, created, Date.now()),
        current: !past,
      });
    }
    return windowStats
      ? windowBreakdown(base, windowStats, statsWindow, open)
      : base;
  }, [
    stats,
    bot,
    windowStats,
    statsWindow,
    open,
    bounds,
    rangeStats,
    created,
    past,
  ]);
  // Per-pair breakdown only earns its space on multi-pair bots. The stored
  // symbolStats seed one row even for a single-pair bot, hence `> 1`.
  const multiPair =
    !!bot.settings?.useMulti ||
    (bot.symbol?.length ?? 0) > 1 ||
    (symbolStats?.length ?? 0) > 1;

  const [range, setRange] = useState<PeriodValue | null>(null);
  // With no range picked, the since view windows the pairs the same way, and
  // the table's range chip says so instead of "All time". Both only matter
  // against an older server; otherwise the table follows the tab's period.
  const sinceRange = useMemo<PeriodValue | null>(
    () =>
      resetAt && statsWindow === 'since'
        ? { from: new Date(resetAt), to: new Date() }
        : null,
    [resetAt, statsWindow]
  );
  const pairRange = range ?? sinceRange;
  const pairStats = useBotPairStats({
    botId,
    type: botType,
    shareId: shareId ?? null,
    from: bounds?.from ?? pairRange?.from.getTime(),
    // Only a picked range has an end; the since window runs to now.
    to: bounds?.to ?? range?.to.getTime(),
    enabled: active && multiPair,
  });
  // The stored rows are lifetime totals, so they cannot stand in for a period.
  const pairsFailed = pairStats.unavailable && bounds !== null;
  const pairRows = useMemo(
    () =>
      pairStats.unavailable && !pairsFailed
        ? buildPairStatsRowsFromSymbolStats(symbolStats)
        : buildPairStatsRows(pairStats.rows),
    [pairStats.unavailable, pairsFailed, pairStats.rows, symbolStats]
  );

  if (isLoading) return <StatsSkeleton />;

  if (isError) {
    return (
      <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
        Statistics could not be loaded.
      </div>
    );
  }

  if (!headline || !breakdown) {
    return (
      <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
        No statistics yet — this bot has not closed any deals.
      </div>
    );
  }

  const body =
    bounds && !rangeStats ? (
      rangeFailed || ranged ? (
        <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
          Statistics could not be loaded.
        </div>
      ) : (
        <StatsSkeleton />
      )
    ) : (
      <>
        {rangeStats?.closedDeals === 0 && (
          <div className="text-center text-sm text-muted-foreground">
            No deals closed in this period
          </div>
        )}
        <BotStatsOverview vm={headline} />
        {/* An older server only has lifetime costs: not for the since view. */}
        {(hasPeriods || !(resetAt && statsWindow === 'since')) && (
          <BotTradingCostsPanel
            botId={botId}
            botType={botType}
            from={
              bounds?.from ??
              (statsWindow === 'since' ? (resetAt ?? undefined) : undefined)
            }
            to={bounds?.to}
            active={active}
          />
        )}
        <BotStatsBreakdown vm={breakdown} />
        {multiPair && (
          <BotPairStatsTable
            botId={botId}
            rows={pairRows}
            isLoading={pairStats.isLoading}
            range={
              bounds
                ? { from: new Date(bounds.from), to: new Date(bounds.to) }
                : pairRange
            }
            // An older backend has no per-pair query, so no range to apply.
            {...(pairStats.unavailable || hasPeriods
              ? {}
              : { onRangeChange: setRange })}
            fromStoredStats={pairStats.unavailable && !pairsFailed}
            hideOpen={past}
            failed={pairsFailed}
          />
        )}
      </>
    );

  // One continuous view, NOT a nested tab set: this already sits behind the
  // drawer's own "Stats" tab, and a second Overview/Stats switcher one level
  // in read as a duplicate of the tab bar right above it. Legacy main-dash
  // needed the switcher because its widget lived inline on the bot page with
  // no tab of its own; here the drawer tab does that job.
  // DrawerSection (a headerless WidgetWrapper) is what carries the "Enter
  // fullscreen" control; without it this tab had no route into full-screen at
  // all. This component is rendered straight into the tab rather than through
  // the drawer widget registry, so it has no widget id of its own — derive a
  // stable one from the bot. `bare` keeps the title off
  // the tab body (the tab bar above already says "Stats") while still naming
  // the widget in the full-screen view.
  return (
    <DrawerSection
      widgetId={`drawer-bot-stats-${botId}`}
      widgetType="drawer-bot-stats"
      title="Statistics"
      bare
    >
      <div className="flex flex-col gap-md">
        {hasPeriods && (
          <StatsPeriodControl
            value={period}
            onChange={setPeriod}
            resetAt={resetAt}
            created={created}
            timeZone={timeZone}
          />
        )}
        {!windows && !windowsFailed && (
          <Skeleton className="h-8 w-32 self-end rounded-md" />
        )}
        {!hasPeriods && resetAt && (
          <div className="flex items-center justify-end gap-xs">
            <div
              role="tablist"
              aria-label="Statistics window"
              className="inline-flex items-center gap-1 rounded-md bg-muted/60 p-1"
            >
              {(
                [
                  ['lifetime', 'Lifetime'],
                  ['since', sinceLabel(resetAt)],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={statsWindow === id}
                  onClick={() => setPeriod({ kind: id })}
                  className={cn(
                    'rounded-sm px-sm py-1 text-xs font-semibold transition-colors',
                    statsWindow === id
                      ? 'bg-primary/10 text-primary ring-1 ring-inset ring-primary/40'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <Tooltip tooltip={windowTooltip(statsWindow, resetAt)} side="bottom">
              <InfoIcon className="h-3.5 w-3.5 text-muted-foreground" />
            </Tooltip>
          </div>
        )}
        {body}
      </div>
    </DrawerSection>
  );
};
