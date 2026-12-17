/**
 * The Trades page's Timeline tab: every fill of every bot (grid, DCA, combo,
 * both hedge legs, Signal, terminal), newest first, one server page at a time,
 * with a CSV export of the whole range (main-app spec 391).
 *
 * Orders, not deals. Paged with the server's keyset cursor ("Load more"); the
 * table neither sorts nor filters on the client, because it only holds the
 * pages loaded so far.
 */
import type { ColumnDef } from '@tanstack/react-table';
import { ExternalLink, History, Loader2 } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { OrderFee, OrderSlippage } from '@/components/trades/OrderCostCells';
import { Button } from '@/components/ui/button';
import {
  BotTypeChip,
  BuySellChip,
  ExchangeChip,
  StrategyChip,
} from '@/components/ui/chip';
import {
  DataTable,
  type DataTableTimelineView,
} from '@/components/ui/data-table/data-table';
import { DateInput } from '@/components/ui/date-input';
import EmptyState from '@/components/ui/empty-state';
import type { TimelineItem } from '@/components/ui/timeline';
import CoinPair from '@/components/widgets/shared/CoinPair';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { useGraphQL } from '@/hooks/useGraphQL';
import { useLatestPrices } from '@/hooks/useLatestPrices';
import { GraphQlQuery } from '@/lib/api';
import { findUSDRate, type PriceData } from '@/lib/utils/unrealizedPnL';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/stores/authStore';
import { BotTypesEnum, type OrderSlippageSource } from '@/types';
import { formatAssetAmount, formatPairPrice } from '@/utils/formatters';
import { formatUsdAsReporting } from '@/utils/reportingCurrency';
import { bpsTone, formatPnlBps } from '@/utils/tradingCosts';
import { getTzDayBounds } from '@/utils/timeUtils';

export type TimelineBotKind =
  'grid' | 'dca' | 'combo' | 'terminal' | 'hedgeDca' | 'hedgeCombo' | 'signal';

export interface OrderTimelineRow {
  id: string;
  time: number;
  botId: string;
  botName: string;
  botKind: TimelineBotKind | null;
  leg: string | null;
  strategy: string | null;
  parentBotId: string | null;
  dealId: string | null;
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  side: 'BUY' | 'SELL';
  type: string;
  typeOrder: string;
  status: string;
  partial: boolean;
  price: number;
  qty: number;
  value: number;
  fee: number | null;
  feeAsset: string | null;
  feeQuote: number | null;
  feeEstimated: boolean | null;
  feeConverted: boolean | null;
  slippageBps: number | null;
  slippageQuote: number | null;
  slippageSource: OrderSlippageSource | null;
  exchange: string;
  exchangeUUID: string;
}

interface TimelineCursor {
  before: number;
  seen: string[];
}

interface OrderTimelineData {
  rows: OrderTimelineRow[];
  next: TimelineCursor | null;
}

const PAGE_SIZE = 100;
const TABLE_ID = 'trades-order-timeline';

const CHIP_TYPE: Record<TimelineBotKind, BotTypesEnum> = {
  grid: BotTypesEnum.grid,
  dca: BotTypesEnum.dca,
  combo: BotTypesEnum.combo,
  terminal: BotTypesEnum.terminal,
  hedgeDca: BotTypesEnum.hedgeDca,
  hedgeCombo: BotTypesEnum.hedgeCombo,
  signal: BotTypesEnum.dca,
};

const ROLE_LABEL: Record<string, string> = {
  dealStart: 'Base',
  dealRegular: 'DCA',
  dealTP: 'Take profit',
  stop: 'Stop loss',
  dealGrid: 'Grid',
  regular: 'Grid',
  swap: 'Swap',
  stab: 'Rebalance',
  rebalance: 'Rebalance',
  split: 'Split',
  fee: 'Fee',
  liquidation: 'Liquidation',
  br: 'Reduce',
  hedge: 'Hedge',
  funding: 'Funding',
};

/** The page a row's bot opens: the hedge / Signal container for a leg. */
const timelineBotRoute = (row: OrderTimelineRow): string => {
  const parent = row.parentBotId;
  switch (row.botKind) {
    case 'grid':
      return `/grid/view/${row.botId}`;
    case 'combo':
      return `/combo/view/${row.botId}`;
    case 'hedgeDca':
      return parent ? `/hedge/bot/view/${parent}` : `/bot/view/${row.botId}`;
    case 'hedgeCombo':
      return parent
        ? `/hedge/combo/view/${parent}`
        : `/combo/view/${row.botId}`;
    case 'signal':
      return parent ? `/signal/view/${parent}` : `/bot/view/${row.botId}`;
    default:
      return `/bot/view/${row.botId}`;
  }
};

/** 'YYYY-MM-DD' in the account zone → that day's first / last ms. */
const dayBound = (
  day: string,
  timeZone: string,
  edge: 'start' | 'end',
): number | undefined => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return undefined;
  const b = getTzDayBounds(Number(m[1]), Number(m[2]), Number(m[3]), timeZone);
  return b ? b[edge] : undefined;
};

export interface OrderTimelineProps {
  paperContext: boolean;
  privacyMode?: boolean;
}

export const OrderTimeline: React.FC<OrderTimelineProps> = ({
  paperContext,
  privacyMode = false,
}) => {
  const timeZone = useAccountTimeZone();
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const range = useMemo(() => {
    const from = fromDay ? dayBound(fromDay, timeZone, 'start') : undefined;
    const to = toDay ? dayBound(toDay, timeZone, 'end') : undefined;
    return {
      ...(from !== undefined && { from }),
      ...(to !== undefined && { to }),
    };
  }, [fromDay, toDay, timeZone]);

  // Pages loaded so far, and the cursor of the one being requested.
  const [pages, setPages] = useState<OrderTimelineRow[][]>([]);
  const [cursor, setCursor] = useState<TimelineCursor | null>(null);
  const rangeKey = `${range.from ?? ''}|${range.to ?? ''}|${paperContext}`;
  useEffect(() => {
    setPages([]);
    setCursor(null);
  }, [rangeKey]);

  const input = useMemo(
    () => ({
      limit: PAGE_SIZE,
      ...range,
      ...(cursor && { before: cursor.before, seen: cursor.seen }),
    }),
    [range, cursor],
  );
  const result = useGraphQL<OrderTimelineData>(
    'getOrderTimeline',
    GraphQlQuery.getOrderTimeline(input),
    { paperContext, staleTime: 30_000 },
  );
  const ok = result.data?.status === 'OK';
  const page = ok ? result.data?.data : undefined;
  const pageIndex = pages.length;
  useEffect(() => {
    if (!page?.rows) return;
    setPages((prev) =>
      prev.length === pageIndex ? [...prev, page.rows] : prev,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  const rows = useMemo(() => pages.flat(), [pages]);
  const next = page?.next ?? null;
  const loading = result.isFetching;

  const loadMore = useCallback(() => {
    if (next) setCursor(next);
  }, [next]);

  const exportingRef = React.useRef(false);
  // The table's own "Export as CSV / JSON": streamed by the server over the
  // whole range, not just the pages loaded here.
  const runExport = useCallback(
    async (format: 'csv' | 'json') => {
      const token = useAuthStore.getState().tokens?.accessToken;
      if (!token) {
        toast.error('Please log in again.');
        return;
      }
      if (exportingRef.current) return;
      exportingRef.current = true;
      const progress = toast.progress('Preparing export…');
      try {
        const base =
          import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
        const qs = new URLSearchParams();
        if (range.from !== undefined) qs.set('from', String(range.from));
        if (range.to !== undefined) qs.set('to', String(range.to));
        qs.set('format', format);
        const res = await fetch(
          `${base.endsWith('/') ? base : `${base}/`}api/orderTimeline/export?${qs}`,
          { headers: { token, 'paper-context': String(paperContext) } },
        );
        if (!res.ok) {
          toast.error(
            res.status === 429
              ? 'An export is already running. Try again when it finishes.'
              : 'Export failed.',
          );
          return;
        }
        const blob = await res.blob();
        // Content-Disposition is not exposed cross-origin: name it here.
        const name = `gainium-fills-${[fromDay, toDay].filter(Boolean).join('_to_') || new Date().toISOString().slice(0, 10)}.${format}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } catch {
        toast.error('Export failed.');
      } finally {
        progress.dismiss();
        exportingRef.current = false;
      }
    },
    [range, paperContext, fromDay, toDay],
  );

  const hide = (s: string) => (privacyMode ? '***' : s);

  // Rows are in their own pair's quote: footer totals convert each row to USD
  // at the current rate and leave out rows the feed cannot price (n/m).
  const prices = useLatestPrices() as PriceData[];
  const quoteToUsd = useCallback(
    (row: OrderTimelineRow, amount: number | null): number => {
      if (amount === null || !Number.isFinite(amount)) return NaN;
      if (amount === 0) return 0;
      const rate = findUSDRate(
        row.quoteAsset,
        prices,
        row.exchange as Parameters<typeof findUSDRate>[2],
      );
      return rate > 0 && Number.isFinite(rate) ? amount * rate : NaN;
    },
    [prices],
  );
  const usdFooter = useCallback(
    (value: number) => (
      <span className="font-bold">
        {privacyMode ? '***' : formatUsdAsReporting(value)}
      </span>
    ),
    [privacyMode],
  );

  const columns = useMemo<ColumnDef<OrderTimelineRow>[]>(
    () => [
      {
        accessorKey: 'time',
        header: 'Time',
        enableSorting: false,
        cell: ({ row }) => {
          const d = new Date(row.original.time);
          return (
            <div className="text-sm whitespace-nowrap">
              <div>{d.toLocaleDateString(undefined, { timeZone })}</div>
              <div className="text-xs text-muted-foreground">
                {d.toLocaleTimeString(undefined, { timeZone })}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'botName',
        header: 'Bot',
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original;
          if (!r.botName) return null;
          return (
            <div className="flex items-center gap-xs min-w-0">
              <div className="font-medium truncate">{r.botName}</div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  window.open(timelineBotRoute(r), '_blank');
                }}
                className="p-1 rounded hover:bg-muted/30"
                title="Open in new tab"
              >
                <ExternalLink className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
          );
        },
      },
      {
        accessorKey: 'botKind',
        header: 'Type',
        enableSorting: false,
        cell: ({ row }) => {
          const kind = row.original.botKind;
          return kind ? (
            <div className="flex items-center">
              <BotTypeChip
                botType={CHIP_TYPE[kind]}
                size="xs"
                chipStyle="solid"
                {...(kind === 'signal' && { label: 'Signal' })}
              />
            </div>
          ) : null;
        },
      },
      {
        accessorKey: 'strategy',
        header: 'Strategy',
        enableSorting: false,
        cell: ({ row }) => {
          const s = (row.original.strategy ?? '').toLowerCase();
          if (!s) return null;
          return (
            <StrategyChip
              strategy={
                s.includes('long')
                  ? 'long'
                  : s.includes('short')
                    ? 'short'
                    : 'neutral'
              }
              size="xs"
              chipStyle="solid"
            />
          );
        },
      },
      {
        id: 'pair',
        header: 'Pair',
        enableSorting: false,
        cell: ({ row }) => (
          <CoinPair
            baseAsset={row.original.baseAsset}
            quoteAsset={row.original.quoteAsset}
            iconSize="sm"
            showText={true}
            textVariant="symbol"
            layout="horizontal"
            className="justify-start"
          />
        ),
      },
      {
        accessorKey: 'side',
        header: 'Side',
        enableSorting: false,
        cell: ({ row }) => (
          <BuySellChip side={row.original.side} size="sm" showIcon={true} />
        ),
      },
      {
        accessorKey: 'typeOrder',
        header: 'Role',
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="text-sm whitespace-nowrap">
              <div>{ROLE_LABEL[r.typeOrder] ?? r.typeOrder}</div>
              <div className="text-xs text-muted-foreground">
                {r.type}
                {r.partial ? ' · partial' : ''}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'price',
        header: 'Price',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-right text-sm whitespace-nowrap">
            {formatPairPrice(row.original.price)} {row.original.quoteAsset}
          </div>
        ),
      },
      {
        accessorKey: 'qty',
        header: 'Amount',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-right text-sm whitespace-nowrap">
            {hide(formatAssetAmount(row.original.qty))} {row.original.baseAsset}
          </div>
        ),
      },
      {
        accessorKey: 'value',
        header: 'Value',
        enableSorting: false,
        meta: {
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          totalsMayLackValues: true,
          totalsValueFn: (r: OrderTimelineRow) => quoteToUsd(r, r.value),
        },
        footerValue: usdFooter,
        cell: ({ row }) => (
          <div className="text-right text-sm whitespace-nowrap">
            {hide(
              row.original.value.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              }),
            )}{' '}
            {row.original.quoteAsset}
          </div>
        ),
      },
      {
        accessorKey: 'fee',
        header: 'Fee',
        enableSorting: false,
        meta: {
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          // A venue fee in an asset the pair cannot price has no feeQuote.
          totalsMayLackValues: true,
          totalsValueFn: (r: OrderTimelineRow) => quoteToUsd(r, r.feeQuote),
        },
        footerValue: usdFooter,
        cell: ({ row }) => {
          const r = row.original;
          if (privacyMode && (r.feeQuote !== null || r.fee !== null))
            return <div className="text-right text-sm">***</div>;
          if (r.feeQuote !== null)
            return (
              <div className="flex justify-end">
                <OrderFee order={r} />
              </div>
            );
          // venue fee in an asset the pair cannot price
          if (r.fee === null) return null;
          return (
            <div className="text-right text-sm text-muted-foreground whitespace-nowrap">
              {formatAssetAmount(r.fee)} {r.feeAsset ?? ''}
            </div>
          );
        },
      },
      {
        accessorKey: 'slippageBps',
        header: 'Slippage',
        enableSorting: false,
        meta: {
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
          totalsMayLackValues: true,
        },
        footerValue: (value: number) =>
          privacyMode ? (
            <span className="font-bold">***</span>
          ) : (
            <span
              className={`font-bold ${
                bpsTone(value) === 'up'
                  ? 'text-success'
                  : bpsTone(value) === 'down'
                    ? 'text-destructive'
                    : ''
              }`}
            >
              {formatPnlBps(value)}
            </span>
          ),
        cell: ({ row }) =>
          privacyMode && row.original.slippageBps !== null ? (
            <div className="text-right text-sm">***</div>
          ) : (
            <div className="flex justify-end text-right">
              <OrderSlippage order={row.original} />
            </div>
          ),
      },
      {
        accessorKey: 'exchange',
        header: 'Exchange',
        enableSorting: false,
        cell: ({ row }) => (
          <ExchangeChip
            exchangeId={row.original.exchangeUUID}
            size="sm"
            layout="stacked"
            chipStyle="soft"
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeZone, privacyMode, quoteToUsd, usdFooter],
  );

  // Timeline view: one item per fill, the trade on the card and the bot
  // under it.
  const timelineView = useMemo<DataTableTimelineView<OrderTimelineRow>>(
    () => ({
      time: (r) => r.time,
      timeZone,
      item: (r): TimelineItem => {
        const time = new Date(r.time).toLocaleTimeString(undefined, {
          timeZone,
          hour: '2-digit',
          minute: '2-digit',
        });
        const fee =
          r.feeQuote !== null ? (
            <OrderFee order={r} />
          ) : r.fee !== null ? (
            <span>
              {formatAssetAmount(r.fee)} {r.feeAsset ?? ''}
            </span>
          ) : null;
        return {
          id: r.id,
          title: `${ROLE_LABEL[r.typeOrder] ?? r.typeOrder}${r.partial ? ' · partial' : ''}`,
          timestamp: time,
          time,
          variant: r.side === 'BUY' ? 'success' : 'error',
          badge: (
            <div className="flex items-center gap-xs">
              <BuySellChip side={r.side} size="sm" showIcon={true} />
              <CoinPair
                baseAsset={r.baseAsset}
                quoteAsset={r.quoteAsset}
                iconSize="sm"
                showText={true}
                textVariant="symbol"
                layout="horizontal"
              />
            </div>
          ),
          content: (
            <div className="flex flex-wrap items-center gap-x-sm text-xs text-muted-foreground">
              <span className="text-foreground">
                {hide(formatAssetAmount(r.qty))} {r.baseAsset}
              </span>
              <span>
                @ {formatPairPrice(r.price)} {r.quoteAsset}
              </span>
              <span>
                ={' '}
                {hide(
                  r.value.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }),
                )}{' '}
                {r.quoteAsset}
              </span>
              {fee && !privacyMode ? (
                <span className="flex items-center gap-xs">Fee {fee}</span>
              ) : null}
              {r.slippageBps !== null && !privacyMode ? (
                <span className="flex items-center gap-xs">
                  Slippage <OrderSlippage order={r} />
                </span>
              ) : null}
            </div>
          ),
          metadata: (
            <>
              {r.botKind ? (
                <BotTypeChip
                  botType={CHIP_TYPE[r.botKind]}
                  size="xs"
                  chipStyle="solid"
                  {...(r.botKind === 'signal' && { label: 'Signal' })}
                />
              ) : null}
              {r.botName ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    window.open(timelineBotRoute(r), '_blank');
                  }}
                  className="flex min-w-0 items-center gap-xs text-xs text-muted-foreground hover:text-foreground"
                  title="Open in new tab"
                >
                  <span className="truncate">{r.botName}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </button>
              ) : null}
              <ExchangeChip
                exchangeId={r.exchangeUUID}
                size="sm"
                chipStyle="soft"
              />
            </>
          ),
        };
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeZone, privacyMode],
  );

  const firstLoad = loading && rows.length === 0;

  const controls = (
    <div className="flex flex-wrap items-center gap-xs">
      <DateInput
        value={fromDay}
        onChange={setFromDay}
        clearable
        placeholder="From"
        {...(toDay && { max: toDay })}
        containerClassName="w-40"
        aria-label="From day"
      />
      <DateInput
        value={toDay}
        onChange={setToDay}
        clearable
        placeholder="To"
        {...(fromDay && { min: fromDay })}
        containerClassName="w-40"
        aria-label="To day"
      />
    </div>
  );

  return (
    <div className="h-full flex flex-col gap-sm">
      <div className="flex-1 overflow-hidden">
        {firstLoad ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <DataTable<OrderTimelineRow, unknown>
            tableId={TABLE_ID}
            columns={columns}
            data={rows}
            getRowId={(r) => r.id}
            enableSorting={false}
            enableColumnFilters={false}
            enableGlobalFilter={false}
            enableColumnVisibility={true}
            enableColumnReordering={false}
            enableGrouping={false}
            enableCardView={false}
            timelineView={timelineView}
            showPagination={false}
            firstToolbarActions={controls}
            onExport={runExport}
            emptyMessage="No fills found"
            emptyContent={
              <EmptyState
                size="page"
                icon={<History className="w-6 h-6" />}
                title={
                  result.data?.status === 'NOTOK'
                    ? 'Could not load fills'
                    : 'No fills yet'
                }
                description={
                  result.data?.status === 'NOTOK'
                    ? (result.data.reason ?? '')
                    : 'Orders your bots fill show up here.'
                }
              />
            }
            className="h-full"
          />
        )}
      </div>
      {next && rows.length > 0 ? (
        <div className="flex justify-center pb-sm">
          <Button
            variant="outline"
            size="sm"
            onClick={loadMore}
            disabled={loading}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
};

export default OrderTimeline;
