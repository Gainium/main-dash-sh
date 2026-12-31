/**
 * Live-bot Statistics → Overview.
 *
 * The headline half of legacy main-dash's "Bot Statistics" widget: confidence
 * grade, the KPI strip (net result / avg daily / open P&L / max equity DD /
 * max deal duration) and the win-rate + profit-factor donuts.
 *
 * It renders the SAME atoms as the backtest results Overview
 * (`statsPrimitives`) so a bot's numbers and a backtest's numbers read
 * identically — which is the whole point of the legacy widget, and the reason
 * it imported the backtest result blocks verbatim.
 *
 * Deliberately NO equity curve or deal-P&L scatter here: the drawer's own
 * Overview tab already renders both (`drawer-performance-chart`), and
 * duplicating them one tab over would be noise.
 */

import type React from 'react';
import { formatUsdAsReporting } from '@/utils/reportingCurrency';

import { Donut, Kpi, MetricRow, Panel } from '../statsPrimitives';
import { BotStatsConfidenceGrade } from './BotStatsConfidenceGrade';
import type { BotStatsHeadlineVM } from './botStatsViewModel';

const fmtUsd = (v: number, d = 2): string =>
  formatUsdAsReporting(v, { decimals: d });

const fmtPct = (v: number, d = 2): string =>
  (v > 0 ? '+' : '') + v.toFixed(d) + '%';

/**
 * Smaller than the backtest modal's 150px default: three of these sit across
 * the drawer's ~600px column, where 150 + panel padding overflows.
 */
const DONUT_SIZE = 132;

export interface BotStatsOverviewProps {
  vm: BotStatsHeadlineVM;
}

export const BotStatsOverview: React.FC<BotStatsOverviewProps> = ({ vm }) => {
  const profitFactorLabel = Number.isFinite(vm.profitFactor)
    ? vm.profitFactor.toFixed(2)
    : '∞';

  const winRate =
    vm.wins + vm.losses > 0 ? (vm.wins / (vm.wins + vm.losses)) * 100 : 0;

  return (
    // Container queries, not viewport ones: this renders inside the bot
    // drawer, a ~600px column on a 1280px screen — `lg:` would fire on the
    // viewport and overflow the drawer.
    <div className="@container flex flex-col gap-md">
      {/* KPI row */}
      <div className="flex flex-wrap gap-sm">
        <Kpi
          label="Net Result"
          value={fmtPct(vm.netPerc)}
          sub={fmtUsd(vm.netUsd)}
          tone={vm.netPerc >= 0 ? 'up' : 'down'}
          big
        />
        <Kpi
          label="Avg Daily Return"
          value={fmtPct(vm.avgDailyPerc)}
          sub={fmtUsd(vm.avgDailyUsd)}
          tone={vm.avgDailyPerc >= 0 ? 'up' : 'down'}
        />
        {vm.period !== 'past' && (
          <Kpi
            label={vm.period ? 'Open P&L now' : 'Open P&L'}
            value={vm.openPnlPerc === null ? '-' : fmtPct(vm.openPnlPerc)}
            sub={vm.openPnlUsd === null ? '' : fmtUsd(vm.openPnlUsd)}
            {...(vm.openPnlPerc === null
              ? { grey: true }
              : {
                  tone:
                    vm.openPnlPerc >= 0 ? ('up' as const) : ('down' as const),
                })}
          />
        )}
        {vm.maxEquityDdPerc !== null && (
          <Kpi
            label={vm.ddLabel ?? 'Max Equity DD'}
            value={vm.maxEquityDdPerc.toFixed(2) + '%'}
            sub={vm.maxEquityDdUsd !== null ? fmtUsd(vm.maxEquityDdUsd) : ''}
            tone="down"
          />
        )}
        <Kpi label="Max Deal Duration" value={vm.maxDealDuration} grey />
        {!vm.period && (
          <Kpi label="Bot Working Time" value={vm.workingTime} grey />
        )}
      </div>

      {/* Grade + the two dials on one row — equal-height grid cells, so the
          short grade card stretches to match the dials instead of leaving a
          column of dead space beside it. Stacks below a ~512px container. */}
      <div className="grid gap-md @lg:grid-cols-3">
        <BotStatsConfidenceGrade
          grade={vm.confidenceGrade}
          deals={vm.closedDeals}
        />
        <Panel title="Win Rate" className="items-center justify-center">
          <Donut
            value={`${winRate.toFixed(0)}%`}
            label="Win Rate"
            size={DONUT_SIZE}
            // Open deals are excluded so the green arc matches the
            // centered win-rate = wins / (wins + losses).
            segments={[
              { value: vm.wins, color: 'var(--color-profit)' },
              { value: vm.losses, color: 'var(--color-loss)' },
            ]}
          />
        </Panel>
        <Panel title="Profit Factor" className="items-center justify-center">
          <Donut
            value={profitFactorLabel}
            label="Profit Factor"
            size={DONUT_SIZE}
            segments={[
              { value: vm.wins, color: 'var(--color-profit)' },
              { value: vm.losses, color: 'var(--color-loss)' },
            ]}
          />
        </Panel>
      </div>

      <Panel title="Performance Metrics">
        <MetricRow k="Deals" v={vm.wins + vm.losses + (vm.period ? 0 : vm.open)} />
        <MetricRow k="Winners" v={vm.wins} tone="up" />
        <MetricRow k="Losers" v={vm.losses} tone="down" />
        {vm.period !== 'past' && (
          <MetricRow k={vm.period ? 'Open now' : 'Open'} v={vm.open} />
        )}
        <div className="my-1.5 border-t border-border/60" />
        <MetricRow k="Deals / day" v={vm.dealsPerDay.toFixed(2)} />
        {!vm.period && (
          <MetricRow
            k="Annualized Return"
            v={vm.annualizedPerc !== null ? fmtPct(vm.annualizedPerc) : '—'}
            tone={
              vm.annualizedPerc === null
                ? 'neutral'
                : vm.annualizedPerc >= 0
                  ? 'up'
                  : 'down'
            }
          />
        )}
      </Panel>
    </div>
  );
};
