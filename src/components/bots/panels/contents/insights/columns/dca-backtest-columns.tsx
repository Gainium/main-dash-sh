import type { ColumnDef } from '@tanstack/react-table';
import {
  Database,
  Download,
  FileUp,
  MoreVertical,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';

import type { BacktestColumnContext } from '@/components/bots/workbench/descriptors/types';
import { Button } from '@/components/ui/button';
import { ProfitLossPercChip, StrategyChip } from '@/components/ui/chip';
import { NoDealClosedCell } from './NoDealClosedCell';
import { noDealClosed } from './noDealClosed';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import InlineNoteCell from '@/components/ui/InlineNoteCell';
import InlineRenameCell from '@/components/ui/InlineRenameCell';
import { BacktestPermanentCheckbox } from '@/components/widgets/bots/backtest';
import CoinPair from '@/components/widgets/shared/CoinPair';
import { isStoredBacktest, NOT_STORED_SHARE_HINT } from '@/lib/shareLinks';
import {
  BotTypesEnum,
  type DCABacktestingResultHistory,
  type SplitTime,
} from '@/types';

/**
 * Column-filter metas shared by the per-type backtest column builders.
 *
 * Pair: one `BASE/QUOTE` option per row (what the CoinPair cell shows); a
 * typed term also matches the raw symbol and either asset.
 */
type BacktestPairRow = {
  symbol?: string;
  baseAsset?: string;
  quoteAsset?: string;
};

export const backtestPairFilterMeta = {
  filterType: 'array' as const,
  getOptionValue: (row: unknown) => {
    const r = row as BacktestPairRow;
    return r.baseAsset && r.quoteAsset
      ? `${r.baseAsset}/${r.quoteAsset}`
      : r.symbol || '';
  },
  getFilterValue: (row: unknown) => {
    const r = row as BacktestPairRow;
    return [
      r.baseAsset && r.quoteAsset ? `${r.baseAsset}/${r.quoteAsset}` : '',
      r.symbol ?? '',
      r.baseAsset ?? '',
      r.quoteAsset ?? '',
    ].filter(Boolean);
  },
};

/** Yes/no column whose field may be missing or null (rendered as "no"). */
export const backtestBooleanFilterMeta = (key: string) => ({
  filterType: 'boolean' as const,
  getFilterValue: (row: unknown) =>
    String(!!(row as Record<string, unknown>)[key]),
});

/** A "Xd Yh Zm" duration cell as fractional days, for its number filter. */
export const splitTimeToDays = (t?: SplitTime | null): number | null =>
  t
    ? (Number(t.d) || 0) + (Number(t.h) || 0) / 24 + (Number(t.min) || 0) / 1440
    : null;

/**
 * DCA backtest table columns — lifted verbatim from BotBacktestPanel's inline
 * useMemo. The 30 columns (Pair..Notes + actions), accessorKeys, and cells are
 * unchanged; the previously closed-over handlers/state are now read off `ctx`.
 *
 * accessorKeys drive sort/visibility persistence keyed by the table id — do
 * NOT rename or drop any, or existing users' saved column prefs silently reset.
 */
export function buildDcaBacktestColumns(
  ctx: BacktestColumnContext<DCABacktestingResultHistory>
): ColumnDef<DCABacktestingResultHistory>[] {
  const {
    user,
    backtestNoteOverrides,
    onSaveNote,
    backtestNameOverrides,
    onRename,
    onShare,
    onLoadIntoForm,
    onLoadDetails,
    onExport,
    onDelete,
    onImportAsPaper,
  } = ctx;

  return [
    {
      accessorKey: 'symbol',
      header: 'Pair',
      meta: backtestPairFilterMeta,
      cell: ({ row }) => {
        const baseAsset = row.original.baseAsset;
        const quoteAsset = row.original.quoteAsset;

        if (!baseAsset || !quoteAsset) {
          return <span className="text-muted-foreground">N/A</span>;
        }

        return (
          <CoinPair
            baseAsset={baseAsset}
            quoteAsset={quoteAsset}
            iconSize="sm"
            showText={true}
          />
        );
      },
    },
    {
      accessorKey: 'serverSide',
      header: 'Server Side',
      meta: backtestBooleanFilterMeta('serverSide'),
      cell: ({ row }) => (
        <div className="text-sm">
          {row.original.serverSide === null
            ? 'no'
            : row.original.serverSide
              ? 'yes'
              : 'no'}
        </div>
      ),
    },
    {
      accessorKey: 'savePermanent',
      header: 'Save Permanently',
      meta: backtestBooleanFilterMeta('savePermanent'),
      cell: ({ row }) => (
        <BacktestPermanentCheckbox
          id={row.original._id ?? ''}
          type={BotTypesEnum.dca}
          checked={!!row.original.savePermanent}
        />
      ),
    },
    {
      accessorKey: 'settings.name',
      header: 'Name',
      meta: { filterType: 'string' },
      cell: ({ row }) => {
        const backtestId = row.original._id ?? '';
        const hasLocalData = !!row.original.hasLocalDetails;
        return (
          <InlineRenameCell
            id={backtestId}
            name={
              backtestNameOverrides[backtestId] ??
              row.original.settings?.name ??
              ''
            }
            onSave={(_id, next, prev) => onRename(row.original, next, prev)}
          >
            {hasLocalData ? (
              <span title="Local backtest details available">
                <Database
                  className="h-3.5 w-3.5 text-primary"
                  aria-label="Local backtest details available"
                />
              </span>
            ) : null}
          </InlineRenameCell>
        );
      },
    },
    {
      accessorKey: 'settings.startCondition',
      header: 'Start Condition',
      meta: { filterType: 'array' },
      cell: ({ row }) => (
        <div className="text-sm">
          {row.original.settings?.startCondition || 'N/A'}
        </div>
      ),
    },
    {
      accessorKey: 'settings.strategy',
      header: 'Strategy',
      meta: {
        filterType: 'array',
        getFilterValue: (row: unknown) =>
          (row as DCABacktestingResultHistory).settings?.strategy || 'LONG',
      },
      cell: ({ row }) => {
        const strategy = row.original.settings?.strategy || 'LONG';
        return <StrategyChip strategy={strategy} size="sm" />;
      },
    },
    {
      accessorKey: 'time',
      header: 'Created Time',
      meta: { filterType: 'date' },
      cell: ({ row }) => {
        const date = row.original.time
          ? new Date(row.original.time).toLocaleString()
          : 'N/A';
        return <div className="text-sm text-muted-foreground">{date}</div>;
      },
    },
    {
      accessorKey: 'financial.avgNetDailyPerc',
      header: 'Avg. Net Daily',
      // Each row is an alternative run: average, never sum.
      meta: {
        filterType: 'number',
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
      },
      footerValue: (value: number) => (
        <span
          className={`font-bold ${value >= 0 ? 'text-success' : 'text-destructive'}`}
        >
          {value >= 0 ? '+' : ''}
          {value.toFixed(2)}%
        </span>
      ),
      cell: ({ row }) => {
        const none = noDealClosed(row.original);
        if (none) return <NoDealClosedCell {...none} />;
        const value = row.original.financial?.avgNetDailyPerc || 0;
        return <ProfitLossPercChip value={value} size="sm" />;
      },
    },
    {
      accessorKey: 'financial.annualizedReturn',
      header: 'Annualized Return',
      // Each row is an alternative run: average, never sum.
      meta: {
        filterType: 'number',
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
        totalsMayLackValues: true,
      },
      footerValue: (value: number) => (
        <span
          className={`font-bold ${value >= 0 ? 'text-success' : 'text-destructive'}`}
        >
          {value >= 0 ? '+' : ''}
          {value.toFixed(2)}%
        </span>
      ),
      cell: ({ row }) => {
        const none = noDealClosed(row.original);
        if (none) return <NoDealClosedCell {...none} />;
        const value = row.original.financial?.annualizedReturn;
        if (value === null || value === undefined)
          return <span className="text-muted-foreground">-</span>;
        return <ProfitLossPercChip value={value} size="sm" />;
      },
    },
    {
      accessorKey: 'financial.maxDrawDownPerc',
      header: '% Max. Draw Down',
      meta: {
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
        filterType: 'number',
        // The cell shows drawdown as a negative percent.
        getNumericFilterValue: (row: unknown) => {
          const { financial } = (row as DCABacktestingResultHistory);
          const v = financial?.maxDrawDownPerc;
          return v === null || v === undefined ? null : -Math.abs(v);
        },
      },
      footerValue: (value: number) => (
        <span className="font-bold text-destructive">
          {value ? '-' : ''}{Math.abs(value).toFixed(2)}%
        </span>
      ),
      cell: ({ row }) => {
        const value = row.original.financial?.maxDrawDownPerc || 0;
        // Drawdown is always shown as negative
        return <ProfitLossPercChip value={-Math.abs(value)} size="sm" />;
      },
    },
    {
      accessorKey: 'financial.maxDrawDownEquityPerc',
      header: '% Max. Equity Draw Down',
      meta: {
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
        totalsMayLackValues: true,
        filterType: 'number',
        // The cell shows drawdown as a negative percent.
        getNumericFilterValue: (row: unknown) => {
          const { financial } = (row as DCABacktestingResultHistory);
          const v = financial?.maxDrawDownEquityPerc;
          return v === null || v === undefined ? null : -Math.abs(v);
        },
      },
      footerValue: (value: number) => (
        <span className="font-bold text-destructive">
          {value ? '-' : ''}{Math.abs(value).toFixed(2)}%
        </span>
      ),
      cell: ({ row }) => {
        const value = row.original.financial?.maxDrawDownEquityPerc;
        if (value === null || value === undefined)
          return <span className="text-muted-foreground">-</span>;
        // Drawdown is always shown as negative
        return <ProfitLossPercChip value={-Math.abs(value)} size="sm" />;
      },
    },
    {
      accessorKey: 'financial.netProfitTotalPerc',
      header: '% Net Profit',
      // Each row is an alternative run: average, never sum.
      meta: {
        filterType: 'number',
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
      },
      footerValue: (value: number) => (
        <span
          className={`font-bold ${value >= 0 ? 'text-success' : 'text-destructive'}`}
        >
          {value >= 0 ? '+' : ''}
          {value.toFixed(2)}%
        </span>
      ),
      cell: ({ row }) => {
        const none = noDealClosed(row.original);
        if (none) return <NoDealClosedCell {...none} />;
        const value = row.original.financial?.netProfitTotalPerc || 0;
        return <ProfitLossPercChip value={value} size="sm" showSign={true} />;
      },
    },
    {
      accessorKey: 'financial.unrealizedPnL',
      header: 'Unrealized Profit',
      meta: { filterType: 'number' },
      cell: ({ row }) => {
        const value = row.original.financial?.unrealizedPnL || 0;
        const isPositive = value >= 0;
        return (
          <span
            className={`text-sm font-medium ${isPositive ? 'text-profit' : 'text-loss'}`}
          >
            {isPositive ? '+' : ''}
            {value.toFixed(8)}
          </span>
        );
      },
    },
    {
      accessorKey: 'duration.botWorkingTimeNumber',
      header: 'Bot Working Time',
      meta: {
        filterType: 'number',
        filterUnit: 'days',
        getNumericFilterValue: (row: unknown) =>
          splitTimeToDays(
            (row as DCABacktestingResultHistory).duration?.botWorkingTime
          ),
      },
      cell: ({ row }) => {
        const workingTime = row.original.duration?.botWorkingTime;
        if (!workingTime) return <div className="text-sm">N/A</div>;
        const d = workingTime.d || 0;
        const h = workingTime.h || 0;
        const min = workingTime.min || 0;
        return (
          <div className="text-sm text-muted-foreground">
            {d}d {h}h {min}m
          </div>
        );
      },
    },
    {
      accessorKey: 'duration.firstDataTime',
      header: 'Start Date',
      meta: { filterType: 'date' },
      cell: ({ row }) => {
        const date = row.original.duration?.firstDataTime
          ? new Date(row.original.duration.firstDataTime).toLocaleString()
          : 'N/A';
        return <div className="text-sm text-muted-foreground">{date}</div>;
      },
    },
    {
      accessorKey: 'duration.lastDataTime',
      header: 'End Date',
      meta: { filterType: 'date' },
      cell: ({ row }) => {
        const date = row.original.duration?.lastDataTime
          ? new Date(row.original.duration.lastDataTime).toLocaleString()
          : 'N/A';
        return <div className="text-sm text-muted-foreground">{date}</div>;
      },
    },
    {
      accessorKey: 'duration.periodName',
      header: 'Testing Period Name',
      meta: { filterType: 'array' },
      cell: ({ row }) => (
        <div className="text-sm">
          {row.original.duration?.periodName || 'N/A'}
        </div>
      ),
    },
    {
      accessorKey: 'duration.maxDealDuration',
      header: 'Max Deal Duration',
      meta: {
        filterType: 'number',
        filterUnit: 'days',
        getNumericFilterValue: (row: unknown) =>
          splitTimeToDays(
            (row as DCABacktestingResultHistory).duration?.maxDealDuration
          ),
      },
      cell: ({ row }) => {
        const maxDuration = row.original.duration?.maxDealDuration;
        if (!maxDuration) return <div className="text-sm">N/A</div>;
        const d = maxDuration.d || 0;
        const h = maxDuration.h || 0;
        const min = maxDuration.min || 0;
        return (
          <div className="text-sm text-muted-foreground">
            {d}d {h}h {min}m
          </div>
        );
      },
    },
    {
      accessorKey: 'interval',
      header: 'Interval',
      meta: { filterType: 'array' },
      cell: ({ row }) => (
        <div className="text-sm">{row.original.interval || 'N/A'}</div>
      ),
    },
    {
      accessorKey: 'numerical.actualPriceDeviation',
      header: 'Actual Price Deviation',
      meta: { filterType: 'number' },
      cell: ({ row }) => {
        const value = row.original.numerical?.actualPriceDeviation;
        return (
          <div className="text-sm">{value !== undefined ? value : 'N/A'}</div>
        );
      },
    },
    {
      accessorKey: 'numerical.all',
      header: 'Deals',
      meta: { filterType: 'number' },
      cell: ({ row }) => (
        <div className="text-sm font-medium">
          {row.original.numerical?.all || 0}
        </div>
      ),
    },
    {
      accessorKey: 'numerical.avgDCATriggered',
      header: 'Avg DCA Orders Triggered',
      meta: { filterType: 'number' },
      cell: ({ row }) => (
        <div className="text-sm">
          {row.original.numerical?.avgDCATriggered || 0}
        </div>
      ),
    },
    {
      accessorKey: 'numerical.dealsPerDay',
      header: 'Deals Per Day',
      meta: { filterType: 'number' },
      cell: ({ row }) => (
        <div className="text-sm">
          {row.original.numerical?.dealsPerDay?.toFixed(1) || '0.0'}
        </div>
      ),
    },
    {
      accessorKey: 'usage.avgRealUsage',
      header: 'Avg Real Usage',
      meta: { filterType: 'number' },
      cell: ({ row }) => (
        <div className="text-sm">
          {row.original.usage?.avgRealUsage?.toFixed(3) || '0.000'}
        </div>
      ),
    },
    {
      accessorKey: 'ratios.buyAndHold.perc',
      header: 'Buy and Hold Return',
      meta: { filterType: 'number' },
      cell: ({ row }) => {
        const value = row.original.ratios?.buyAndHold?.perc;
        if (value === null || value === undefined)
          return <div className="text-sm">-</div>;
        const isPositive = value >= 0;
        return (
          <div
            className={`text-sm ${isPositive ? 'text-green-600' : 'text-red-600'}`}
          >
            {isPositive ? '+' : ''}
            {value.toFixed(2)}%
          </div>
        );
      },
    },
    {
      accessorKey: 'ratios.profitFactor',
      header: 'Profit Factor',
      meta: {
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
        totalsMayLackValues: true,
        filterType: 'number',
        // A missing profit factor renders as ∞ (no losing deals).
        getNumericFilterValue: (row: unknown) =>
          (row as DCABacktestingResultHistory).ratios?.profitFactor ??
          Infinity,
      },
      footerValue: (value: number) => (
        <span className="font-bold">{value.toFixed(2)}</span>
      ),
      cell: ({ row }) => {
        const value = row.original.ratios?.profitFactor;
        if (value === null || value === undefined)
          return <div className="text-sm">∞</div>;
        return <div className="text-sm">{value.toFixed(2)}</div>;
      },
    },
    {
      accessorKey: 'ratios.sharpe',
      header: 'Sharpe Ratio',
      // Each row is an alternative run: average, never sum.
      meta: {
        filterType: 'number',
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
        totalsMayLackValues: true,
      },
      footerValue: (value: number) => (
        <span className="font-bold">{value.toFixed(3)}</span>
      ),
      cell: ({ row }) => {
        const value = row.original.ratios?.sharpe;
        if (value === null || value === undefined)
          return <div className="text-sm">-</div>;
        return <div className="text-sm">{value.toFixed(3)}</div>;
      },
    },
    {
      accessorKey: 'ratios.sortino',
      header: 'Sortino Ratio',
      // Each row is an alternative run: average, never sum.
      meta: {
        filterType: 'number',
        enableTotalsRow: true,
        totalsDefaultAggregation: 'average',
        totalsMayLackValues: true,
      },
      footerValue: (value: number) => (
        <span className="font-bold">{value.toFixed(3)}</span>
      ),
      cell: ({ row }) => {
        const value = row.original.ratios?.sortino;
        if (value === null || value === undefined)
          return <div className="text-sm">-</div>;
        return <div className="text-sm">{value.toFixed(3)}</div>;
      },
    },
    {
      accessorKey: 'ratios.cwr',
      header: 'CWR',
      meta: { filterType: 'number' },
      cell: ({ row }) => {
        const value = row.original.ratios?.cwr;
        if (value === null || value === undefined)
          return <div className="text-sm">-</div>;
        return <div className="text-sm">{value.toFixed(4)}</div>;
      },
    },
    {
      accessorKey: 'note',
      header: 'Notes',
      meta: { filterType: 'string' },
      size: 200,
      cell: ({ row }) => {
        const backtestId = row.original._id ?? '';
        const currentNote =
          backtestNoteOverrides[backtestId] ?? row.original.note ?? '';
        return (
          <InlineNoteCell
            id={backtestId}
            note={currentNote}
            onSave={onSaveNote}
          />
        );
      },
    },
    {
      id: 'actions',
      header: 'Actions',
      meta: {
        pinned: 'right',
      },
      cell: ({ row }) => {
        const backtest = row.original;
        // Only locally-stored backtests (full payload hydrated in IndexedDB,
        // same signal as the Database icon on the Name column) can be exported.
        const canExport = !!backtest.hasLocalDetails;
        // A row kept only in this browser has no server copy to share.
        const stored = isStoredBacktest(backtest);
        return (
          <div className="flex items-center justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={!stored}
                  onClick={() => onShare(backtest)}
                >
                  <Share2 className="mr-2 h-4 w-4" />
                  {stored ? (
                    'Share'
                  ) : (
                    <span className="flex flex-col">
                      <span>Share</span>
                      <span className="text-xs">{NOT_STORED_SHARE_HINT}</span>
                    </span>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onLoadIntoForm(backtest)}>
                  <Upload className="mr-2 h-4 w-4" />
                  Load in settings
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void onLoadDetails(backtest)}>
                  <FileUp className="mr-2 h-4 w-4" />
                  Load details
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!canExport}
                  onClick={() => onExport(backtest)}
                >
                  <Download className="mr-2 h-4 w-4" />
                  Export
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onDelete([backtest._id])}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </DropdownMenuItem>
                {user?.importAsPaper && (
                  <DropdownMenuItem
                    onClick={() => void onImportAsPaper(backtest)}
                  >
                    <Upload className="mr-2 h-4 w-4" />
                    Import as paper bot
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
    },
  ];
}
