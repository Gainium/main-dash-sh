/* eslint-disable spacing/no-hardcoded-font-size */
import { EditedDealIcon } from '@/components/trades/EditedDealIcon';
import { DealActionsMenu } from '@/features/deals/actions/DealActionsMenu';
import { dealRefFromTrade } from '@/features/deals/actions/dealRef';
import { useChartColors } from '@/hooks/useChartColors';
import { useDealOrders } from '@/hooks/useDealOrders';
import { useLongPressMenu } from '@/hooks/useLongPressMenu';
import { useDealPriceHistory } from '@/hooks/useDealPriceHistory';
import { DealCandles } from '@/components/trades/DealCandles';
import { DealAxisBreaks } from '@/components/trades/DealAxisBreaks';
import { axisBreaks, brokenScale } from '@/utils/trades/axisBreak';
import {
  layoutPnlRange,
  roiAtPrice,
  type RangeLevel,
} from '@/utils/trades/pnlRangeLevels';
import {
  projectComboExitRoi,
  projectDcaExitLevels,
} from '@/utils/trades/projectExitLevels';
import { DealFillMarker } from '@/components/trades/DealFillMarker';
import { useChartFillMarkerStore } from '@/stores/chartFillMarkerStore';
import { useInViewOnce } from '@/hooks/useInViewOnce';
import { cn, formatTradingPair } from '@/lib/utils';
import { BotTypesEnum } from '@/types';
import type { TransformedTrade } from '@/types/dcaDeal';
import {
  buildBotViewRoute,
  withDealDeepLink,
} from '@/utils/bots/navigation';
import { formatNumber } from '@/utils/numberFormatter';
import { useReportingCurrency } from '@/hooks/useReportingCurrency';
import {
  calculateDealNetPnl,
  calculateDealOpenPnl,
} from '@/lib/utils/tradingMetrics';
import { formatPairPrice } from '@/utils/formatters';
import { extractPairAssets, findTradingPair } from '@/utils/pairs';
import { useTradingPairsDataStore } from '@/stores/tradingPairsDataStore';
import { useUserFeesStore } from '@/stores/userFeesStore';
import {
  deriveExitLevels,
  deriveTradeLevels,
} from '@/utils/trades/deriveTradeLevels';
import {
  buildDealChartRows,
  typicalFillNotional,
  timeTicks,
  type DealChartRow,
} from '@/utils/trades/dealChartSeries';
import {
  ChevronRight,
  ExternalLink,
  FoldVertical,
  Minus,
  MoreVertical,
  MoveHorizontal,
  Plus,
  UnfoldVertical,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ComposedChart,
    Line,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import getLatestPrices from '../../helper/price';
import { DealOrdersDialog } from '../widgets/shared/DealOrdersDialog';
import { TrailingBadge } from './TrailingBadge';
import {
  DealClosedOutsideBadge,
  DealProfitUnknown,
} from './DealClosedOutsideBadge';
import { isDealProfitUnknown } from '@/lib/utils/dealClosedOutside';
import { Slot } from '@/lib/extensions';
import { orderDataToViewOrder } from '@/utils/orders/viewOrder';
import { baseRemainderAddFundsIds } from '@/utils/mapOrderName';
import { DualArcProgressGauge } from '../ui/DualArcProgressGauge';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import {
    BotTypeChip,
    ExchangeChip,
    ProfitAndPerc,
    StatusChip,
    StrategyChip,
    TimeChip,
} from '../ui/chip';
import { PendingLiveValue } from '../ui/pending-live-value';
import { Tooltip as HelpTooltip } from '../ui/tooltip';
import { DealStartBlockedNotice } from '../deals/DealStartBlockedNotice';
import { DealOrderBlockedNotice } from '../deals/DealOrderBlockedNotice';
import {
  activeDealOrderBlock,
  dealDisplayStatus,
  dealOrderBlockedTooltip,
} from '@/lib/utils/dealOrderBlocked';
import CoinPair from '../widgets/shared/CoinPair';
import { TradeDetailDrawer } from './TradeDetailDrawer';
import {
  useDealPositionRing,
  usePositionEntriesLabel,
} from '@/hooks/useSinglePosition';

export interface TradeCardProps {
  trade: TransformedTrade;
  onClick?: () => void;
  className?: string;
  privacyMode?: boolean;
  // Enhanced card options
  enableEnhancedView?: boolean;
  showChart?: boolean;
  // Option to show drawer with chart on left and details on right
  showTradeDrawer?: boolean;
  /** The deal's bot type; the card loads the deal's orders with it. */
  botType?: BotTypesEnum;
}

/**
 * Formats a price for axis ticks / pills / tooltips with a sensible, magnitude
 * aware number of decimals and thousands separators (e.g. 88,096 / 105.01 /
 * 0.2345). Avoids the noisy 8-decimal output the raw domain produced.
 */
function formatAxisPrice(value: number): string {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  const decimals = abs >= 1000 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

/**
 * Native SVG label for a Recharts `ReferenceLine`: a coloured price pill drawn
 * in the Y-axis column (far left), on top of the grey tick labels and aligned to
 * the line's height, plus a "% to reach" tag at the right end of the line. Drawn
 * in the SVG so it tracks the line exactly; `viewBox` is the line's plot-area
 * rect (x = plot left, width = plot width, y = the line).
 */
const ReferenceLineLabel = (props: {
  viewBox?: { x?: number; y?: number; width?: number; height?: number };
  priceText?: string;
  pctText?: string | null;
  /** What the line is (TP, SL, DCA…), drawn at its start. */
  name?: string;
  color?: string;
}) => {
  const { viewBox, priceText = '', pctText, name, color = '#888' } = props;
  const lineX = viewBox?.x ?? 0;
  const y = viewBox?.y ?? 0;
  const width = viewBox?.width ?? 0;
  const pillH = 15;
  const padX = 4;
  const pillW = Math.max(priceText.length * 6.2 + padX * 2, 22);
  // Butt the pill's RIGHT edge against the line's start (plot-area left), so the
  // line appears to emanate from the pill (Cornix-style) — no gap between them.
  // It overlaps the grey tick column at this height; the opaque fill covers it.
  const pillX = Math.max(1, lineX - pillW);
  return (
    <g>
      <rect
        x={pillX}
        y={y - pillH / 2}
        rx={3}
        ry={3}
        width={pillW}
        height={pillH}
        fill={color}
      />
      <text
        x={pillX + padX}
        y={y}
        dominantBaseline="central"
        fontSize={10.5}
        fontWeight={600}
        fill="#ffffff"
      >
        {priceText}
      </text>
      {name ? (
        <text
          x={lineX + 4}
          y={y - 7}
          dominantBaseline="central"
          fontSize={9.5}
          fontWeight={700}
          letterSpacing={0.3}
          fill={color}
          // A card-coloured outline keeps the name readable over candles.
          stroke="var(--color-card)"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {name}
        </text>
      ) : null}
      {pctText ? (
        <text
          x={lineX + width - 4}
          y={y - 7}
          textAnchor="end"
          dominantBaseline="central"
          fontSize={10.5}
          fontWeight={700}
          fill={color}
        >
          {pctText}
        </text>
      ) : null}
    </g>
  );
};

/**
 * The average-price line's label: a quiet "AVG" in the axis column where the
 * other lines have their price pill (inside the plot it would sit on the base
 * order's fill marker, which fills at that price). The price is under the
 * chart and on hover.
 */
const AvgLineLabel = (props: {
  viewBox?: { x?: number; y?: number };
  priceText?: string;
}) => {
  const x = props.viewBox?.x ?? 0;
  const y = props.viewBox?.y ?? 0;
  return (
    <g>
      <title>{`Average price ${props.priceText ?? ''}`}</title>
      <text
        x={x - 3}
        y={y}
        textAnchor="end"
        dominantBaseline="central"
        fontSize={9}
        fontWeight={700}
        letterSpacing={0.3}
        fill="var(--color-muted-foreground)"
        stroke="var(--color-card)"
        strokeWidth={3}
        paintOrder="stroke"
      >
        AVG
      </text>
    </g>
  );
};

/** Half the widest P/L readout ("-100.00%") at 10px — the clamp inset that
 *  keeps the marker's label inside the track at either end. */
const MARKER_LABEL_INSET = 26;

/**
 * Horizontal range track showing where the deal's current P/L sits between its
 * worst drawdown (left extreme) and best run-up (right extreme). The extremes
 * are the deal's max adverse / favorable excursion; the marker is the live P/L.
 * Renders nothing when neither extreme is known (no stats yet).
 *
 * Both extremes carry a caption and the live value is printed under the
 * marker: bare numbers at each end read as an arbitrary range with nothing
 * saying which end is which or where the dot sits (forum #4951).
 */
const PnlRangeTrack: React.FC<{
  /** Current deal-wide P/L as a percentage (banked + open; realized ROI once
   *  closed) — the same measure the drawdown / run-up ends are tracked on. */
  current: number;
  /** Worst drawdown magnitude (positive %). */
  drawdown: number;
  /** Best run-up magnitude (positive %). */
  runUp: number;
  /** Average entry price, surfaced on the break-even tick's tooltip. */
  avgPriceDisplay?: string | undefined;
  /** The open TP / SL as P/L % on the same basis. */
  levels?: RangeLevel[];
}> = ({ current, drawdown, runUp, avgPriceDisplay, levels = [] }) => {
  // Far TP / SL: the bar keeps its Worst–Best scale until tapped.
  const [expanded, setExpanded] = useState(false);
  const worst = -Math.abs(drawdown);
  const best = Math.abs(runUp);
  const layout = layoutPnlRange({
    worst,
    best,
    current,
    levels,
    expanded,
  });
  if (!layout) return null;
  const { min, max } = layout;
  const span = max - min;
  const toPct = (v: number) =>
    Math.min(100, Math.max(0, ((v - min) / span) * 100));
  const markerPos = toPct(current);
  const zeroPos = toPct(0);
  // The tinted stretch is the swing (Worst→Best); on the to-scale view the
  // track beyond it, out to TP / SL, stays plain.
  const swingLo = toPct(Math.min(worst, current));
  const swingHi = toPct(Math.max(best, current));
  const isLoss = current < 0;
  const fmt = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
  const fmtShort = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  const levelColor = (name: RangeLevel['name']) =>
    name === 'TP' ? 'text-profit' : 'text-loss';
  const toggle = layout.canExpand
    ? (e: React.SyntheticEvent) => {
        e.stopPropagation();
        setExpanded((x) => !x);
      }
    : undefined;
  const toggleTitle = expanded ? 'Worst to best' : 'Show to scale';
  const levelText = layout.levels.map((l) => (
    <span
      key={l.name}
      className={cn('tabular-nums', l.roi < 0 ? 'text-loss' : 'text-profit')}
    >
      {l.name} {fmtShort(l.roi)}
    </span>
  ));
  return (
    <div className="mt-2">
      {/* Both extremes, captioned, above the track: the numbers mean nothing
          on their own (forum #4951), so each sits under the word for it. */}
      <div className="flex items-center justify-between gap-2 text-[10px] leading-none">
        <span className="flex flex-col gap-0.5">
          <span className="text-muted-foreground">Worst</span>
          <span className="font-medium tabular-nums text-loss">
            {fmt(worst)}
          </span>
        </span>
        {layout.levels.length > 0 &&
          (toggle ? (
            // Styled like the chart's zoom control: a tap switches the bar
            // between Worst→Best and the to-scale view with TP / SL.
            <button
              type="button"
              title={toggleTitle}
              aria-label={toggleTitle}
              aria-pressed={expanded}
              onClick={toggle}
              onPointerDown={(e) => e.stopPropagation()}
              className={cn(
                'flex items-center gap-1 rounded-md border border-border px-1 py-0.5 font-medium hover:bg-muted/50',
                expanded && 'bg-muted/60'
              )}
            >
              {levelText}
              <MoveHorizontal className="h-2.5 w-2.5 text-muted-foreground" />
            </button>
          ) : (
            <span className="flex items-center gap-1 font-medium">
              {levelText}
        </span>
          ))}
        <span className="flex flex-col items-end gap-0.5">
          <span className="text-muted-foreground">Best</span>
          <span className="font-medium tabular-nums text-profit">
            {fmt(best)}
          </span>
        </span>
      </div>
      <div
        className={cn('relative h-2.5 mt-1.5', toggle && 'cursor-pointer')}
        onClick={toggle}
        title={toggle ? toggleTitle : undefined}
      >
        {/* Track: loss-tinted up to break-even, profit-tinted beyond. */}
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full overflow-hidden bg-muted-foreground/15">
          <div
            className="absolute inset-y-0 bg-loss/25"
            style={{
              left: `${swingLo}%`,
              width: `${Math.max(0, zeroPos - swingLo)}%`,
            }}
          />
          <div
            className="absolute inset-y-0 bg-profit/25"
            style={{
              left: `${zeroPos}%`,
              width: `${Math.max(0, swingHi - zeroPos)}%`,
            }}
          />
        </div>
        {/* Break-even tick — the price the deal averages into, so name it on
            hover rather than leaving an unexplained hairline. */}
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex w-2 justify-center"
          style={{ left: `${zeroPos}%` }}
          title={
            avgPriceDisplay
              ? `Break-even — avg price ${avgPriceDisplay}`
              : 'Break-even'
          }
        >
          <div className="w-px h-2.5 bg-border" />
        </div>
        {/* TP / SL: a tick where they sit, or an arrow past the end they are
            beyond when the bar is on its Worst→Best scale. */}
        {layout.levels.map((l) =>
          l.pos !== null ? (
            <div
              key={l.name}
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex w-2 justify-center"
              style={{ left: `${l.pos}%` }}
              title={`${l.name} ${fmt(l.roi)}`}
            >
              <div
                className={cn(
                  'w-0.5 h-3 rounded-full',
                  !l.color && (l.name === 'TP' ? 'bg-profit' : 'bg-loss')
                )}
                style={l.color ? { backgroundColor: l.color } : undefined}
              />
              {/* Named under the tick, like its line on the chart, unless
                  the live value sits there (the chip above names it). */}
              {Math.abs(l.pos - markerPos) >= 14 && (
                <span
                  className={cn(
                    'absolute top-full mt-0.5 text-[9px] font-bold leading-none tracking-wide',
                    !l.color && levelColor(l.name),
                    l.pos > 90
                      ? 'right-0'
                      : l.pos < 10
                        ? 'left-0'
                        : 'left-1/2 -translate-x-1/2'
                  )}
                  style={l.color ? { color: l.color } : undefined}
                >
                  {l.name}
                </span>
              )}
            </div>
          ) : (
            <ChevronRight
              key={l.name}
              className={cn(
                'absolute top-1/2 -translate-y-1/2 h-3 w-3',
                !l.color && levelColor(l.name),
                l.beyond === 'left' ? '-left-3 rotate-180' : '-right-3'
              )}
              style={l.color ? { color: l.color } : undefined}
              aria-label={`${l.name} ${fmt(l.roi)}`}
            />
          )
        )}
        {/* Current-P/L marker. */}
        <div
          className={cn(
            'absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full ring-2 ring-card',
            isLoss ? 'bg-loss' : 'bg-profit'
          )}
          style={{ left: `${markerPos}%` }}
        />
      </div>
      {/* Live value, parked under the marker so the dot reads on its own. */}
      <div className="relative h-3 mt-1">
        <span
          className={cn(
            'absolute top-0 whitespace-nowrap text-[10px] font-semibold leading-none tabular-nums',
            isLoss ? 'text-loss' : 'text-profit'
          )}
          // Always centred on the dot. The clamp only bites within half a
          // label of either end, where it slides to a stop instead of
          // hanging past the card's padding — snapping the alignment to
          // left/right there read as "not centred" on a wide card, because
          // a marker at 92% has room to centre and was flipped anyway.
          style={{
            left: `clamp(${MARKER_LABEL_INSET}px, ${markerPos}%, calc(100% - ${MARKER_LABEL_INSET}px))`,
            transform: 'translateX(-50%)',
          }}
        >
          {fmt(current)}
        </span>
      </div>
    </div>
  );
};

const EnhancedCard = React.memo(
  ({
    trade,
    privacyMode = false,
    showChart = false,
    tradingPair,
    symbolAssets,
    botTypeForChip,
    isLongTrade,
    avgPriceLabel,
    avgPriceDisplay,
    initialPriceLabel,
    initialPriceDisplay,
    currentPriceDisplay,
    currentPrice = null,
    botType,
  }: TradeCardProps & {
    tradingPair: string;
    symbolAssets: {
      baseAsset: string;
      quoteAsset: string;
      symbolString: string;
    };
    botTypeForChip: BotTypesEnum;
    isLongTrade: boolean;
    avgPriceLabel: string;
    avgPriceDisplay: string;
    initialPriceLabel: string;
    initialPriceDisplay: string;
    currentPriceDisplay: string | null;
    currentPrice?: number | null;
  }) => {
    const [ordersDialogOpen, setOrdersDialogOpen] = useState(false);
    // Mobile: a long press anywhere on the card opens the actions menu
    // directly — the floating ⋮ pill is a small target on touch.
    const {
      open: actionsMenuOpen,
      setOpen: setActionsMenuOpen,
      shouldSuppressClick,
      longPressHandlers,
    } = useLongPressMenu();

    // The card's own onClick lives on the parent <Card>; swallow the click
    // the browser synthesises after a long press before it bubbles there.
    const handleCardContentClick = useCallback(
      (e: React.MouseEvent) => {
        if (shouldSuppressClick()) {
          e.stopPropagation();
          e.preventDefault();
        }
      },
      [shouldSuppressClick]
    );

    // Hook for theme colors
    const colors = useChartColors();


    // Each open-deal card loads its own orders (the dashboard store isn't
    // pre-populated for all deals). Gate on showChart && active so closed or
    // chart-less cards don't fire a query — plus on demand once the usage
    // gauge's orders dialog is opened, which is the only way a closed or
    // chart-less card ever needs them.
    // Cards far down a long list wait until they scroll near the viewport
    // before loading candles and orders.
    const [chartRef, chartInView] = useInViewOnce();
    const ordersEnabled = Boolean(
      (showChart && trade.active && chartInView) || ordersDialogOpen
    );
    // Sparkline zoom: 0 = the whole deal, each step a shorter recent window.
    const [zoom, setZoom] = useState(0);
    // Full price range instead of the cut axis (click a cut to open it).
    const [fullRange, setFullRange] = useState(false);
    const { orders, isLoading: ordersLoading } = useDealOrders(
      ordersEnabled ? (trade.botId ?? '') : '',
      ordersEnabled ? (trade.id ?? '') : '',
      botType ?? BotTypesEnum.dca
    );

    // The orders dialog speaks `ViewOrder`; the deal query returns raw
    // `OrderData`. Reuse the same mapper the drawer tables go through so both
    // views label an order identically.
    const ordersForDialog = useMemo(
      () =>
        ordersDialogOpen
          ? (() => {
              const baseRemainderIds = baseRemainderAddFundsIds(orders);
              return orders.map((o) =>
                orderDataToViewOrder(o, trade.exchange, baseRemainderIds)
              );
            })()
          : [],
      [ordersDialogOpen, orders, trade.exchange]
    );

    // Candle history + live `now` tail point for the sparkline.
    const {
      priceData,
      isLoading: candlesLoading,
      windowStart,
      windowEnd,
      intervalMs,
      zoomLevels,
      windowLabel,
    } = useDealPriceHistory(trade, currentPrice ?? null, {
      zoom,
      enabled: Boolean(showChart && chartInView),
    });

    // Reference lines derived from the deal's live open orders, each tagged
    // with the order side that produced it.
    const orderLevels = useMemo(
      () => deriveTradeLevels(trade, orders, currentPrice ?? null),
      [trade, orders, currentPrice]
    );
    // The deal's TP / SL orders, wherever they sit (the bar shows them).
    const exitLevels = useMemo(
      () => deriveExitLevels(trade, orders, currentPrice ?? null),
      [trade, orders, currentPrice]
    );
    const isComboTrade = trade.type === 'Combo' || trade.type === 'Hedge Combo';
    // The user's taker fee on this pair, which the engine adds to a TP / SL.
    const exitFee = useUserFeesStore(
      (st) =>
        st.getFee(
          trade.exchangeUUID ?? '',
          typeof trade.symbol === 'string' ? trade.symbol : trade.symbol?.symbol
        )?.taker ?? 0
    );
    // A TP / SL the bot keeps itself, with no exchange order (a market or
    // split close, most stop losses): placed from the deal's settings.
    const projectedExit = useMemo(() => {
      if (!trade.active || isComboTrade || trade.type === 'Grid') return {};
      const p = projectDcaExitLevels({
        settings: trade.exitSettings,
        avgPrice: Number(trade.avgPrice) || 0,
        initialPrice: trade.initialPrice ?? null,
        currentPrice: currentPrice ?? null,
        isLong: isLongTrade,
        fee: exitFee,
      });
      return {
        ...(exitLevels.TP || p.tp === undefined ? {} : { tp: p.tp }),
        ...(exitLevels.SL || p.sl === undefined ? {} : { sl: p.sl }),
      };
    }, [
      trade.active,
      isComboTrade,
      trade.type,
      trade.exitSettings,
      trade.avgPrice,
      trade.initialPrice,
      exitFee,
      currentPrice,
      isLongTrade,
      exitLevels,
    ]);
    // A bot-managed TP / SL takes a side of the chart only when no order line
    // is there: a DCA order next to the price stays the line, and the level
    // still shows on the Worst/Best bar.
    const { topLine, topSide, topName, bottomLine, bottomSide, bottomName } =
      useMemo(() => {
        const l = { ...orderLevels };
        const exitSide = isLongTrade ? 'SELL' : 'BUY';
        const [above, below] = isLongTrade
          ? [projectedExit.tp, projectedExit.sl]
          : [projectedExit.sl, projectedExit.tp];
        const aboveName = isLongTrade ? 'TP' : 'SL';
        const belowName = isLongTrade ? 'SL' : 'TP';
        if (above !== undefined && l.topLine === undefined) {
          l.topLine = above;
          l.topSide = exitSide;
          l.topName = aboveName;
        }
        if (below !== undefined && l.bottomLine === undefined) {
          l.bottomLine = below;
          l.bottomSide = exitSide;
          l.bottomName = belowName;
        }
        return l;
      }, [orderLevels, projectedExit, isLongTrade]);

    // Colour each line by ORDER SIDE: SELL = red, BUY = green. (TP/SL on a long
    // are sells -> red; DCA buys -> green. Works for shorts too.)
    const topColor = topSide === 'BUY' ? colors.success : colors.destructive;
    const bottomColor =
      bottomSide === 'SELL' ? colors.destructive : colors.success;

    // How far the price must move from "now" to reach a reference line.
    const pctToReach = (line?: number): string | null => {
      if (
        typeof line !== 'number' ||
        currentPrice == null ||
        !Number.isFinite(currentPrice) ||
        currentPrice === 0
      ) {
        return null;
      }
      const pct = ((line - currentPrice) / currentPrice) * 100;
      return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
    };

    // The hook appends a lone live tail when there are no candles; the chart
    // only makes sense once we have real candle history (>1 point).
    const hasPriceData = useMemo(() => priceData.length > 1, [priceData]);

    // Map the derived levels onto the existing TP/SL JSX so colors / reference
    // lines keep working unchanged: topLine = green TP, bottomLine = red SL.
    const takeProfitPrice = useMemo(
      () => (typeof topLine === 'number' ? topLine : undefined),
      [topLine]
    );
    const stopLossPrice = useMemo(
      () => (typeof bottomLine === 'number' ? bottomLine : undefined),
      [bottomLine]
    );

    // Grid / combo bots have no averaging-down TP to evolve; instead we show
    // their sell fills (red dots) alongside buy fills (green dots).
    const isGridOrCombo = useMemo(
      () => ['Combo', 'Hedge Combo', 'Grid'].includes(trade.type),
      [trade.type]
    );

    // One ts-sorted series on a numeric time axis: candle closes, fill
    // markers at the time and price they really filled (grouped per candle
    // and side), and for DCA the take-profit stepping as entries fill.
    //
    // DIRECTION MATTERS: a long averages in with BUYs, a short with SELLs, so
    // the TP curve follows the entry side given by `isLongTrade`.
    const chartData = useMemo<DealChartRow[]>(() => {
      const intraday = windowEnd - windowStart <= 2 * 24 * 60 * 60 * 1000;
      return buildDealChartRows({
        priceData,
        orders,
        isLong: isLongTrade,
        intervalMs,
        windowStart,
        entryPrice: Number(trade.entryPrice || trade.avgPrice || 0),
        // The open TP: the sell above a long, the buy below a short.
        tpPrice: isGridOrCombo
          ? null
          : isLongTrade
            ? topSide === 'SELL' && typeof topLine === 'number'
              ? topLine
              : null
            : bottomSide === 'BUY' && typeof bottomLine === 'number'
              ? bottomLine
              : null,
        formatTime: (ts) => {
          const d = new Date(ts);
          return intraday
            ? d.toLocaleString([], {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
        },
        });
    }, [
      priceData,
      orders,
      topLine,
      topSide,
      bottomLine,
      bottomSide,
      trade.entryPrice,
      trade.avgPrice,
      isLongTrade,
      isGridOrCombo,
      intervalMs,
      windowStart,
      windowEnd,
    ]);

    // Fill markers match the TradingView chart's: rings sized against the
    // deal's typical order, unless the chart menu turned that off.
    const fillReference = useMemo(() => typicalFillNotional(orders), [orders]);
    const fillSizeByValue = useChartFillMarkerStore((s) => s.sizeByValue);

    // X-axis ticks: evenly spaced over the window, the last one reads "now".
    const xTicks = useMemo(
      () => timeTicks(windowStart, windowEnd),
      [windowStart, windowEnd]
    );
    const formatXTick = useCallback(
      (ts: number) => {
        if (ts >= windowEnd) return 'now';
        const d = new Date(ts);
        return windowEnd - windowStart <= 2 * 24 * 60 * 60 * 1000
          ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      },
      [windowStart, windowEnd]
    );

    // Y-axis domain. Zoom from the TOP anchor (entry / TP / evolving TP / candle
    // high, whichever is highest) to the BOTTOM anchor (lowest candle price or
    // next DCA/buy line), so every line — including the early, higher TP — fits.
    // Average entry price, drawn as a quiet line on the chart.
    const avgLinePrice = Number(trade.avgPrice || trade.entryPrice || 0);
    const { yMin, yMax, scale, yTicks, canCut, showAvg } = useMemo(() => {
      const isPrice = (v: unknown): v is number =>
        typeof v === 'number' && Number.isFinite(v) && v > 0;
      const candle = chartData
        .flatMap((d) => [
          d.price,
          d.ohlc?.high,
          d.ohlc?.low,
          d.buyMarker,
          d.sellMarker,
        ])
        .filter(isPrice);
      const tps = chartData.map((d) => d.tp).filter(isPrice);
      const entry = Number(trade.entryPrice || trade.avgPrice || 0);
      const levels = [topLine, bottomLine, entry, avgLinePrice, ...tps].filter(
        isPrice
      );
      const all = [...candle, ...levels];
      if (all.length === 0) {
        return {
          yMin: 0,
          yMax: 1,
          scale: brokenScale([], 0),
          yTicks: [0, 1],
          canCut: false,
          showAvg: false,
        };
      }
      const top = Math.max(...all);
      const bottom = Math.min(...all);
      // A level far from the candles is cut out of the axis (Telegram chart
      // rule), unless the user opened the full range.
      const cuts =
        candle.length === 0
          ? []
          : axisBreaks(Math.min(...candle), Math.max(...candle), levels, 0.15);
      const breaks = fullRange ? [] : cuts;
      const cut = breaks.reduce((a, b) => a + (b.end - b.start), 0);
      const scale = brokenScale(breaks, top - bottom - cut);
      const lo = scale.toAxis(bottom);
      const hi = scale.toAxis(top);
      const span = hi - lo;
      // Tight zoom: small relative padding so TP sits near the top and DCA near
      // the bottom. Magnitude-relative so sub-$1 assets aren't blown out.
      const pad = span > 0 ? span * 0.08 : Math.max(Math.abs(hi) * 0.02, 1e-9);
      let yMin = lo - pad;
      const yMax = hi + pad;
      if (lo >= 0 && yMin < 0) yMin = 0; // prices are never negative

      // Evenly spaced grey ticks, minus any that would sit in a cut or touch
      // a line's price pill (the pill plus a tick label need about a fifth
      // of the card's short plot either side).
      const lineYs = [topLine, bottomLine]
        .filter(isPrice)
        .map((v) => scale.toAxis(v));
      const near = (yMax - yMin) * 0.09;
      // The average price, unless it would run through a line's name (the
      // name sits just above its line, ~15px of the card's short plot).
      const avgY = isPrice(avgLinePrice) ? scale.toAxis(avgLinePrice) : null;
      const showAvg =
        avgY !== null &&
        !lineYs.some((y) => Math.abs(avgY - y) < (yMax - yMin) * 0.16);
      const nearLine = (yMax - yMin) * 0.22;
      const steps = 4;
      const yTicks = Array.from(
        { length: steps + 1 },
        (_, i) => yMin + ((yMax - yMin) * i) / steps
      ).filter(
        (t) =>
          !scale.gaps.some((g) => t > g.start - near && t < g.end + near) &&
          !lineYs.some((y) => Math.abs(t - y) < nearLine) &&
          !(showAvg && Math.abs(t - (avgY as number)) < near * 1.5)
      );
      return {
        yMin,
        yMax,
        scale,
        yTicks,
        canCut: cuts.length > 0,
        showAvg,
      };
    }, [
      avgLinePrice,
      chartData,
      topLine,
      bottomLine,
      trade.entryPrice,
      trade.avgPrice,
      fullRange,
    ]);

    const showChartControls = hasPriceData && (zoomLevels > 1 || canCut);

    // Quote-denominated cost basis used as the ROI denominator and the
    // "Cost (Invested)" display. A SHORT spot position holds BASE (its
    // usage.current.quote is 0), so the old `trade.cost || trade.value || …`
    // fell through to trade.value — the *realized profit* in USD — yielding
    // absurd ROIs (e.g. -10 USD ÷ 0.24 = -4273%) and a "0.24 DOGE" label.
    // Value the base position in quote terms instead.
    const investedAmount = useMemo(() => {
      if (trade.cost) return trade.cost;
      if (!isLongTrade) {
        const baseQty = trade.usage?.current?.base || 0;
        const px = currentPrice || trade.avgPrice || trade.entryPrice || 0;
        if (baseQty > 0 && px > 0) return baseQty * px;
      }
      return trade.usage?.current?.quote || 0;
    }, [
      trade.cost,
      trade.usage,
      trade.avgPrice,
      trade.entryPrice,
      isLongTrade,
      currentPrice,
    ]);
    // investedAmount is always quote-denominated, so label it in the quote asset
    // for both long and short (a short previously mislabelled a USD figure as
    // the base coin, e.g. "0.24 DOGE").
    const investedCurrencySymbol = symbolAssets.quoteAsset;
    const investedDisplay = useMemo(
      () =>
        privacyMode
          ? '***'
          : `${formatNumber(investedAmount, false)} ${investedCurrencySymbol}`,
      [investedAmount, investedCurrencySymbol, privacyMode]
    );
    // Inputs for the sparkline's compact hover tooltip (unrealized P/L at the
    // hovered price). Precomputed here so the tooltip closure stays cheap.
    const avgEntry = useMemo(
      () => Number(trade.entryPrice || trade.avgPrice || 0),
      [trade.entryPrice, trade.avgPrice]
    );
    const positionSize = useMemo(
      () => Number(trade.size || trade.currentBalance?.base || 0),
      [trade.size, trade.currentBalance?.base]
    );
    const realizedRoi = useMemo(() => {
      const base = investedAmount || 0;
      if (base <= 0) return 0;
      if (typeof trade.pnl === 'number') {
        return (trade.pnl / base) * 100;
      }
      if (typeof trade.profit?.totalUsd === 'number') {
        return (trade.profit.totalUsd / base) * 100;
      }
      return 0;
    }, [investedAmount, trade.pnl, trade.profit?.totalUsd]);
    // Open position only: what the deal already banked is under Realized.
    const openUnrealized = useMemo(
      () =>
        Number(
          calculateDealOpenPnl({
            active: trade.active,
            unrealizedProfit: trade.unrealizedProfit,
            realizedProfit: trade.profit?.totalUsd,
          }) || 0
        ),
      [trade.active, trade.unrealizedProfit, trade.profit?.totalUsd]
    );
    const unrealizedRoi = useMemo(() => {
      const base = investedAmount || 0;
      if (base <= 0) return 0;
      return (openUnrealized / base) * 100;
    }, [investedAmount, openUnrealized]);

    // A deal with a single order (just the base buy) has no DCA ladder, so its
    // usage gauge would always read ~100% — meaningless. Hide it in that case.
    // Single-position bots: the position's entries (it has no DCA ladder).
    // Every entry also counts as a level, so a position must be told apart by
    // its entries, not by `levels`.
    const positionEntries = usePositionEntriesLabel(trade.id);
    const positionRing = useDealPositionRing(trade.id);
    const hasDca = !positionEntries && (trade.levels?.all ?? 0) > 1;

    // The P/L summary box shows realized P/L for closed deals, unrealized for
    // open ones — exactly one applies per card.
    const isClosedDeal = !trade.active;
    const pnlBoxValue = isClosedDeal ? trade.pnl || 0 : openUnrealized;
    const pnlBoxRoi = isClosedDeal ? realizedRoi : unrealizedRoi;
    const pnlBoxLabel = isClosedDeal ? 'Realized' : 'Unrealized';
    const pnlPending = !isClosedDeal && !!trade.unrealizedPending;
    // The range bar's Worst/Best are main-app's `stats.drawdownPercent` /
    // `runUpPercent`, tracked on the WHOLE deal marked to market — what it has
    // banked (a combo's grid sells, Reduce Funds, partial TP) plus the open
    // position. The headline "Unrealized" is the open position alone, so using
    // it as the marker put the dot on a different scale from its own ends: a
    // combo deal with banked grid profit plotted below its own "Worst". Place
    // the marker on the deal-wide value instead, the one the ends are built on.
    // A combo's ends are divided by its max usage unless its TP basis is
    // `filled`; `rangeBasis` carries that denominator.
    const rangeRoi = useMemo(() => {
      if (isClosedDeal) return realizedRoi;
      const base = trade.rangeBasis || investedAmount || 0;
      if (base <= 0) return 0;
      return (
        (calculateDealNetPnl({
          active: trade.active,
          unrealizedProfit: trade.unrealizedProfit,
          realizedProfit: trade.profit?.totalUsd,
        }) /
          base) *
        100
      );
    }, [
      isClosedDeal,
      realizedRoi,
      trade.rangeBasis,
      investedAmount,
      trade.active,
      trade.unrealizedProfit,
      trade.profit?.totalUsd,
    ]);
    // The open TP and SL as P/L % on the Worst/Best bar's own basis, moved
    // from the live P/L by the price distance (open deals only).
    const rangeLevels = useMemo<RangeLevel[]>(() => {
      if (isClosedDeal || typeof currentPrice !== 'number') return [];
      const out: RangeLevel[] = [];
      // A combo closes when its own P&L reaches the TP / SL %: the bar's %.
      const comboRoi = isComboTrade
        ? projectComboExitRoi(trade.exitSettings)
        : {};
      // An exit closes the position: a sell on a long, a buy on a short.
      const exitSide = isLongTrade ? 'SELL' : 'BUY';
      for (const name of ['TP', 'SL'] as const) {
        const level = exitLevels[name];
        const key = name === 'TP' ? 'tp' : 'sl';
        const price = level?.price ?? projectedExit[key];
        const roi =
          price !== undefined
            ? roiAtPrice({
                price,
                current: currentPrice,
                currentRoi: rangeRoi,
                positionSize,
                basis: trade.rangeBasis || investedAmount || 0,
                isLong: isLongTrade,
              })
            : (comboRoi[key] ?? null);
        if (roi === null) continue;
        // Coloured like its line on the chart: by order side.
        const color =
          (level?.side ?? exitSide) === 'SELL'
            ? colors.destructive
            : colors.success;
        out.push({ name, roi, color });
      }
      return out;
    }, [
      isClosedDeal,
      currentPrice,
      exitLevels,
      projectedExit,
      isComboTrade,
      trade.exitSettings,
      rangeRoi,
      positionSize,
      trade.rangeBasis,
      investedAmount,
      isLongTrade,
      colors.destructive,
      colors.success,
    ]);

    // On that scale zero is where the whole deal breaks even, which is no
    // longer the average buy price once something was banked, so only name the
    // price on the break-even tick while nothing has been.
    const hasBankedProfit =
      !isClosedDeal && Math.abs(Number(trade.profit?.totalUsd) || 0) > 0;
    const symbolString = useMemo(
      () =>
        typeof trade.symbol === 'string' ? trade.symbol : trade.symbol.symbol,
      [trade.symbol]
    );
    const dealRef = useMemo(() => dealRefFromTrade(trade), [trade]);
    return (
      <>
        <DealOrdersDialog
          open={ordersDialogOpen}
          onClose={() => setOrdersDialogOpen(false)}
          dealId={trade.id}
          botId={trade.botId ?? ''}
          symbol={symbolString}
          exchange={trade.exchange}
          orders={ordersForDialog}
          isLoading={ordersLoading}
        />
        {/* The Card around this already pads by p-sm; on phones a second
            p-md inset left the content a third narrower than the card. */}
        <CardContent
          className="p-md max-md:p-1 relative"
          style={{ isolation: 'isolate' }}
          onClickCapture={handleCardContentClick}
          {...longPressHandlers}
        >
          {/* Floating actions — hover-reveal on desktop, always visible on
              mobile (matches BotCard / WidgetWrapper pattern) */}
          <div
            className={cn(
              'absolute right-2 top-2 flex items-center gap-1 rounded-md border border-border/60 bg-muted/95 px-1 py-0.5 shadow-sm backdrop-blur-sm transition-all duration-200 ease-out z-10',
              'opacity-100 translate-x-0 pointer-events-auto',
              'sm:pointer-events-none sm:opacity-0 sm:translate-x-3 sm:group-hover/card:pointer-events-auto sm:group-hover/card:opacity-100 sm:group-hover/card:translate-x-0 sm:group-focus-within/card:pointer-events-auto sm:group-focus-within/card:opacity-100 sm:group-focus-within/card:translate-x-0',
              // An open menu pins the pill in place in every breakpoint.
              actionsMenuOpen &&
                'sm:pointer-events-auto sm:opacity-100 sm:translate-x-0'
            )}
          >
            {/* Terminal deals live in the terminal — they have no bot page
                to link to (the route would resolve to a broken DCA view). */}
            {trade.botId &&
              botTypeForChip !== BotTypesEnum.terminal &&
              !trade.terminal && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    window.open(
                      withDealDeepLink(
                        buildBotViewRoute(botTypeForChip, trade.botId),
                        trade.id
                      ),
                      '_blank'
                    );
                  }}
                  aria-label="Open bot in new tab"
                  className="shrink-0 p-1 rounded hover:bg-muted/60"
                  title="Open bot in new tab"
                >
                  <ExternalLink className="w-4 h-4 text-muted-foreground" />
                </button>
              )}
            <DealActionsMenu
              deal={dealRef}
              surface="tradeCard"
              open={actionsMenuOpen}
              onOpenChange={setActionsMenuOpen}
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Deal actions"
                >
                  <MoreVertical className="w-4 h-4" />
                </Button>
              }
            />
          </div>

          {/* Header — pair, chips, bot name (no inline external-link; that
              lives in the floating pill above) */}
          <div className="flex flex-col gap-xs mb-3 min-w-0">
            <div className="flex items-center gap-xs min-w-0">
              <CoinPair
                baseAsset={symbolAssets.baseAsset}
                quoteAsset={symbolAssets.quoteAsset}
                pair={tradingPair}
                iconSize="md"
                showText={true}
                className="text-2xl font-bold"
                layout="horizontal"
              />
              {/* Status + trailing stack: an armed trailing exit replaces the
                  deal's TP/SL, so the dot alone hides what will close it. */}
              <div className="flex flex-col items-start gap-0.5">
                <StatusChip
                  status={dealDisplayStatus(trade) ?? trade.status}
                  tooltip={dealOrderBlockedTooltip(trade)}
                  size="sm"
                  dotOnly={true}
                />
                <TrailingBadge
                  mode={trade.trailingMode}
                  level={trade.trailingLevel}
                  quoteAsset={symbolAssets.quoteAsset}
                />
                <DealClosedOutsideBadge deal={trade} />
              </div>
            </div>

            <div className="flex items-center gap-xs flex-wrap">
              <BotTypeChip
                botType={botTypeForChip}
                size="xs"
                chipStyle="soft"
              />
              <StrategyChip
                strategy={trade.strategy}
                size="xs"
                chipStyle="solid"
              />
              {trade.botId &&
                (trade.type === 'DCA' || trade.type === 'Combo') && (
                  <Slot
                    name="deal.badges"
                    dealId={trade.id}
                    botId={trade.botId}
                    botType={trade.type === 'Combo' ? 'combo' : 'dca'}
                  />
                )}
            </div>

            {trade.botName && (
              <div className="flex min-w-0 items-center gap-xs">
                <div className="text-base font-semibold text-foreground truncate">
                  {trade.botName}
                </div>
                <EditedDealIcon keys={trade.editedSettings} />
              </div>
            )}
          </div>

          {/* Progress gauge on left and P&L boxes on right */}
          {trade.usagePercentage !== undefined &&
            trade.pnl !== undefined &&
            trade.cost !== undefined && (
              <div className="mb-4">
                <div className="flex items-start gap-md mb-4">
                  {/* Left side - Usage gauge (only meaningful when a DCA ladder
                      exists; a single-order deal would always read ~100%). */}
                  {!hasDca && positionEntries && (
                    <div
                      className="shrink-0 w-20 text-center"
                      title="Entries in this single position, counting the base order"
                    >
                      <div className="text-xs text-muted-foreground mb-2">
                        Entries
                      </div>
                      <div className="text-lg font-semibold">
                        {positionEntries}
                      </div>
                    </div>
                  )}
                  {hasDca && (
                    <div
                      className="shrink-0 w-20 cursor-pointer transition-opacity hover:opacity-80"
                      role="button"
                      tabIndex={0}
                      title="View this deal's orders"
                      // Same target as the deals table's usage ring: the ring
                      // is the one place that says how many DCA levels have
                      // filled, so it should open the list of them here too.
                      onClick={(e) => {
                        e.stopPropagation();
                        setOrdersDialogOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          setOrdersDialogOpen(true);
                        }
                      }}
                    >
                      <div className="text-xs text-muted-foreground mb-2">
                        Usage
                      </div>
                      <DualArcProgressGauge
                        size={72}
                        outerPercentage={
                          positionRing
                            ? positionRing.percent
                            : trade.outerGaugePercent || 0
                        }
                        innerPercentage={0}
                        outerProgressColor={colors.success}
                        innerProgressColor={colors.warning}
                        trailColor="var(--color-border)"
                        centerText={
                          positionRing
                            ? positionRing.centerText
                            : `${(trade.outerGaugePercent || 0).toFixed(0)}%`
                        }
                        label={
                          positionRing
                            ? positionRing.label
                            : `${trade.levels.complete}/${trade.levels.all}`
                        }
                        animate={true}
                        showInnerGauge={trade.showInnerGauge || false}
                      />
                    </div>
                  )}

                  {/* Right side - compact P&L: value + % inline, with a range
                      track placing current P/L between drawdown & run-up. */}
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-muted-foreground mb-0.5">
                      {pnlBoxLabel}
                    </div>
                    {isDealProfitUnknown(trade) ? (
                      // No range track either: its marker would place the
                      // unknown result.
                      <DealProfitUnknown className="text-sm font-semibold" />
                    ) : (
                      <>
                        <ProfitAndPerc
                          value={pnlBoxValue}
                          {...(isClosedDeal &&
                            trade.profitAsset && {
                              quoteAsset: trade.profitAsset,
                              quoteValue: trade.profit?.native,
                            })}
                          percentage={pnlBoxRoi}
                          privacyMode={privacyMode}
                          chipPosition="right"
                          size="md"
                          pending={pnlPending}
                        />
                        <PnlRangeTrack
                          current={rangeRoi}
                          drawdown={trade.drawdown || 0}
                          runUp={trade.runUp || 0}
                          avgPriceDisplay={
                            hasBankedProfit ? undefined : avgPriceDisplay
                          }
                          levels={rangeLevels}
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* Financial Price Chart */}
                {showChart && (
                  <div
                    ref={chartRef}
                    // No focus ring when a click on the chart (a cut) focuses
                    // recharts' SVG; keyboard focus still shows one.
                    className="h-32 mb-2 relative [&_.recharts-surface:focus:not(:focus-visible)]:outline-none [&_.recharts-wrapper:focus:not(:focus-visible)]:outline-none"
                  >
                    {hasPriceData ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={chartData}
                          // A strip above the plot for the zoom / range control,
                          // so it never covers a line's % tag.
                          margin={{
                            top: showChartControls ? 26 : 10,
                            right: 6,
                            left: 2,
                            bottom: 10,
                          }}
                          >
                          {/* The cut sits under the lines so their names
                              stay readable where it runs next to one. */}
                          <DealAxisBreaks
                            gaps={scale.gaps}
                            onExpand={() => setFullRange(true)}
                            />
                        {showAvg && (
                          <ReferenceLine
                            y={scale.toAxis(avgLinePrice)}
                            stroke="var(--color-muted-foreground)"
                            strokeOpacity={0.6}
                            strokeWidth={1}
                            strokeDasharray="3 3"
                            label={
                              <AvgLineLabel
                                priceText={formatAxisPrice(avgLinePrice)}
                              />
                            }
                          />
                        )}
                        {typeof takeProfitPrice === 'number' && (
                          <ReferenceLine
                              y={scale.toAxis(takeProfitPrice)}
                            stroke={topColor}
                            strokeWidth={2}
                            strokeDasharray="none"
                            label={
                              <ReferenceLineLabel
                                priceText={formatAxisPrice(takeProfitPrice)}
                                pctText={pctToReach(takeProfitPrice)}
                                  name={topName}
                                color={topColor}
                              />
                            }
                          />
                        )}
                        {typeof stopLossPrice === 'number' && (
                          <ReferenceLine
                              y={scale.toAxis(stopLossPrice)}
                            stroke={bottomColor}
                            strokeWidth={2}
                            strokeDasharray="none"
                            label={
                              <ReferenceLineLabel
                                priceText={formatAxisPrice(stopLossPrice)}
                                pctText={pctToReach(stopLossPrice)}
                                  name={bottomName}
                                color={bottomColor}
                              />
                            }
                          />
                        )}

                          <DealCandles
                            rows={chartData}
                            intervalMs={intervalMs}
                            toAxis={scale.toAxis}
                            padLeft={6}
                            padRight={6}
                            upColor={colors.success}
                            downColor={colors.destructive}
                        />

                        {/* Evolving take-profit (DCA only): steps DOWN as buys
                            fill. Grid/combo have no averaging-down TP. */}
                        {!isGridOrCombo && (
                          <Line
                            type="stepAfter"
                              dataKey={(r: DealChartRow) =>
                                r.tp === null ? null : scale.toAxis(r.tp)
                              }
                              stroke={isLongTrade ? topColor : bottomColor}
                            strokeWidth={1.5}
                            strokeDasharray="4 3"
                            strokeOpacity={0.85}
                            dot={false}
                            activeDot={false}
                            connectNulls
                            isAnimationActive={false}
                          />
                        )}

                        {/* isAnimationActive must stay false on every series
                            in this sparkline: recharts' JavascriptAnimate
                            calls setState from its unmount cleanup, and a
                            batch of cards unmounting mid-animation (e.g.
                            closing deals from card view) trips React's
                            nested-update limit (minified error #185). */}
                          {/* Invisible close series: gives the tooltip a value
                            to read on candle rows; the candles draw the price. */}
                        <Line
                            type="linear"
                            dataKey={(r: DealChartRow) =>
                              r.price === null ? null : scale.toAxis(r.price)
                            }
                            stroke="none"
                          dot={false}
                            activeDot={false}
                          isAnimationActive={false}
                        />

                          {/* Fill markers at the time and price the orders
                            filled: one per candle and side, larger when
                            several orders filled in it. BUY = green,
                            SELL = red, like the level lines. */}
                          {(['buy', 'sell'] as const).map((side) => (
                        <Line
                              key={side}
                              type="linear"
                              dataKey={(r: DealChartRow) => {
                                const v =
                                  side === 'buy' ? r.buyMarker : r.sellMarker;
                                return v === null ? null : scale.toAxis(v);
                          }}
                            stroke="none"
                            isAnimationActive={false}
                            activeDot={false}
                            dot={(props: {
                              cx?: number;
                              cy?: number;
                                payload?: DealChartRow;
                              index?: number;
                            }) => {
                                const { cx, cy, payload, index } = props;
                                const group = payload?.[side];
                              if (
                                  !group ||
                                typeof cx !== 'number' ||
                                typeof cy !== 'number'
                              ) {
                                  // No fill on this row: render nothing at all,
                                  // not an empty node per candle.
                                  return <React.Fragment key={index} />;
                              }
                              return (
                                  <DealFillMarker
                                    key={index}
                                    cx={cx}
                                    cy={cy}
                                    side={side}
                                    notional={group.notional}
                                    reference={fillReference}
                                    sizeByValue={fillSizeByValue}
                                  />
                              );
                            }}
                          />
                          ))}

                        <Tooltip
                          wrapperStyle={{ zIndex: 30, outline: 'none' }}
                          cursor={{
                            stroke: 'var(--color-muted-foreground)',
                            strokeDasharray: '3 3',
                          }}
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) {
                              return null;
                            }
                              const row = payload[0]?.payload as
                                DealChartRow | undefined;
                              if (!row) return null;
                              const price =
                                row.price ?? row.buy?.price ?? row.sell?.price;
                              if (
                                typeof price !== 'number' ||
                                !Number.isFinite(price)
                              )
                                return null;
                              const when = row.time;
                              const fillLines = (
                                [
                                  ['Bought', row.buy, colors.success],
                                  ['Sold', row.sell, colors.destructive],
                                ] as const
                              ).filter(([, g]) => g);
                            const pnl = isLongTrade
                              ? (price - avgEntry) * positionSize
                              : (avgEntry - price) * positionSize;
                            const roi =
                              investedAmount > 0
                                ? (pnl / investedAmount) * 100
                                : 0;
                            const pnlColor =
                              pnl < 0 ? colors.destructive : colors.success;
                            return (
                              <div className="rounded-md bg-popover text-popover-foreground shadow-lg px-2.5 py-1.5 text-xs">
                                <div className="text-[10px] text-muted-foreground">
                                  {when}
                                </div>
                                  {fillLines.map(([label, g, color]) => (
                                    <div
                                      key={label}
                                      className="flex items-center justify-between gap-3"
                                    >
                                      <span style={{ color }}>
                                        {label}
                                        {g && g.count > 1 ? ` ×${g.count}` : ''}
                                      </span>
                                      <span className="font-medium tabular-nums">
                                        {g ? formatAxisPrice(g.price) : ''}
                                      </span>
                                    </div>
                                  ))}
                                  {row.price !== null && (
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-muted-foreground">
                                    Price
                                  </span>
                                  <span className="font-medium tabular-nums">
                                    {formatAxisPrice(price)}
                                  </span>
                                </div>
                                  )}
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-muted-foreground">
                                    P/L
                                  </span>
                                  <span
                                    className="font-semibold tabular-nums"
                                    style={{ color: pnlColor }}
                                  >
                                    {privacyMode
                                      ? '••••'
                                      : `${pnl >= 0 ? '+' : '-'}${Math.abs(
                                          pnl
                                        ).toFixed(
                                          2
                                        )} ${symbolAssets.quoteAsset} (${
                                          roi >= 0 ? '+' : ''
                                        }${roi.toFixed(2)}%)`}
                                  </span>
                                </div>
                              </div>
                            );
                          }}
                        />

                        <XAxis
                            dataKey="ts"
                            type="number"
                            scale="time"
                            domain={[windowStart, windowEnd]}
                            allowDataOverflow
                            // Room for a fill marker on the first or last candle.
                            padding={{ left: 6, right: 6 }}
                            ticks={xTicks}
                            tickFormatter={formatXTick}
                          axisLine={false}
                          tickLine={false}
                          tick={{
                            fontSize: 11,
                            fill: 'var(--color-muted-foreground)',
                          }}
                          height={20}
                        />

                        <YAxis
                          domain={[yMin, yMax]}
                          ticks={yTicks}
                          interval={0}
                          axisLine={false}
                          tickLine={false}
                          tick={{
                            fontSize: 11,
                            fill: 'var(--color-muted-foreground)',
                          }}
                            tickFormatter={(value) =>
                              formatAxisPrice(scale.fromAxis(value))
                            }
                          width={44}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                    ) : candlesLoading || !chartInView ? (
                      <div className="h-full rounded bg-muted/30 animate-pulse" />
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded">
                        Chart data unavailable
                      </div>
                    )}
                    {showChartControls && (
                      <div
                        // Shown on card hover like the ⋮ menu (it sits over
                        // the newest prices); always on touch, and while
                        // zoomed so the current window stays readable.
                        className={cn(
                          'absolute top-0 right-0 z-10 flex items-center rounded-md border border-border bg-background/80 backdrop-blur-sm text-muted-foreground transition-opacity focus-within:opacity-100',
                          zoom === 0 &&
                            !fullRange &&
                            'sm:opacity-0 sm:group-hover/card:opacity-100 sm:group-focus-within/card:opacity-100'
                        )}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        {canCut && (
                          <button
                            type="button"
                            aria-label={
                              fullRange
                                ? 'Cut empty price range'
                                : 'Show full price range'
                            }
                            title={
                              fullRange
                                ? 'Cut empty price range'
                                : 'Show full price range'
                            }
                            onClick={() => setFullRange((f) => !f)}
                            className={cn(
                              'h-4 w-4 flex items-center justify-center hover:text-foreground',
                              zoomLevels > 1 && 'border-r border-border'
                            )}
                          >
                            {fullRange ? (
                              <FoldVertical className="h-3 w-3" />
                            ) : (
                              <UnfoldVertical className="h-3 w-3" />
                            )}
                          </button>
                        )}
                        {zoomLevels > 1 && (
                          <>
                            <button
                              type="button"
                              aria-label="Zoom out"
                              disabled={zoom === 0}
                              onClick={() => setZoom((z) => Math.max(0, z - 1))}
                              className="h-4 w-4 flex items-center justify-center hover:text-foreground disabled:opacity-30 disabled:cursor-default"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="px-0.5 text-[9px] leading-none tabular-nums min-w-[20px] text-center">
                              {windowLabel}
                            </span>
                            <button
                              type="button"
                              aria-label="Zoom in"
                              disabled={zoom >= zoomLevels - 1}
                              onClick={() =>
                                setZoom((z) => Math.min(zoomLevels - 1, z + 1))
                              }
                              className="h-4 w-4 flex items-center justify-center hover:text-foreground disabled:opacity-30 disabled:cursor-default"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </>
                        )}
                  </div>
                )}
                  </div>
                )}
              </div>
            )}

          {/* Invested and Avg Price */}
          <div className="grid grid-cols-2 gap-md mb-4">
            <div>
              <div className="text-xs text-muted-foreground mb-1">
                Cost (Invested)
              </div>
              <div className="text-lg font-semibold">{investedDisplay}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1">
                {avgPriceLabel}
              </div>
              <div className="text-lg font-semibold">{avgPriceDisplay}</div>
            </div>
          </div>

          {/* Additional Info Section */}
          <div className="grid grid-cols-2 gap-md mb-4 pt-2 border-t border-border">
            <div>
              <div className="text-xs text-muted-foreground">
                {initialPriceLabel}
              </div>
              <div className="text-sm font-medium">{initialPriceDisplay}</div>
            </div>

            <div>
              <div className="text-xs text-muted-foreground">Current Price</div>
              <div className="text-sm font-medium">
                {currentPriceDisplay !== null ? (
                  currentPriceDisplay
                ) : (
                  <span className="text-muted-foreground">Loading...</span>
                )}
              </div>
            </div>
          </div>

          {/* Footer with exchange chip and trade-duration chip. The creation
              date/time lives in the duration tooltip rather than its own cell. */}
          <div className="flex items-center justify-between pt-3 border-t border-border/50">
            <ExchangeChip
              exchangeId={trade.exchangeUUID || trade.exchange}
              size="xs"
              chipStyle="ghost"
              layout="stacked"
            />
            {trade.workingTime &&
              (() => {
                const createdDate =
                  trade.createdTime ??
                  (trade.created ? new Date(trade.created) : null);
                const durationChip = (
                  <TimeChip
                    time={trade.workingTime}
                    size="xs"
                    chipStyle="ghost"
                  />
                );
                if (!createdDate) return durationChip;
                const createdLabel = `Created ${createdDate.toLocaleDateString()} · ${createdDate.toLocaleTimeString(
                  [],
                  { hour: '2-digit', minute: '2-digit' }
                )}`;
                return (
                  <HelpTooltip tooltip={createdLabel}>
                    {durationChip}
                  </HelpTooltip>
                );
              })()}
          </div>
        </CardContent>
      </>
    );
  }
);

const SimpleCard = React.memo(
  ({
    trade,
    tradingPair,
    symbolAssets,
    avgPriceLabel,
    avgPriceDisplay,
    initialPriceLabel,
    initialPriceDisplay,
    currentPriceDisplay,
    botTypeForChip,
    privacyMode = false,
  }: TradeCardProps & {
    tradingPair: string;
    symbolAssets: {
      baseAsset: string;
      quoteAsset: string;
      symbolString: string;
    };
    botTypeForChip: BotTypesEnum;
    avgPriceLabel: string;
    avgPriceDisplay: string;
    initialPriceLabel: string;
    initialPriceDisplay: string;
    currentPriceDisplay: string | null;
  }) => {
    const { currency, toReporting, holding } = useReportingCurrency();
    const realizedProfitDisplay = useMemo(
      () =>
        privacyMode
          ? '***'
          : // `profit.totalUsd` is in US dollars whatever the quote asset.
            `${formatNumber(
              holding(
                trade.profitAsset,
                trade.profit?.native ?? 0,
                trade.profit?.totalUsd || 0
              ),
              true
            )} ${currency.code}`,
      [privacyMode, trade.profit, trade.profitAsset, holding, currency]
    );
    // Open position only: what the deal already banked is under Realized.
    const openUnrealized = Number(
      calculateDealOpenPnl({
        active: trade.active,
        unrealizedProfit: trade.unrealizedProfit,
        realizedProfit: trade.profit?.totalUsd,
      }) || 0
    );
    const unrealizedProfitDisplay = useMemo(
      () =>
        privacyMode
          ? '***'
          : // The canonical fee-inclusive uPnL is in US dollars.
            `${formatNumber(toReporting(openUnrealized), true)} ${currency.code}`,
      [privacyMode, openUnrealized, toReporting, currency]
    );
    const fundingDisplay = useMemo(
      () =>
        privacyMode
          ? '***'
          : `${formatNumber(
              holding(
                symbolAssets.quoteAsset,
                trade.funding?.total || 0,
                trade.funding?.totalUsd || 0
              ),
              true
            )} ${currency.code}`,
      [privacyMode, trade.funding, holding, symbolAssets.quoteAsset, currency]
    );
    return (
      <>
        {/* Header Section */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex flex-col gap-xs">
            <div className="flex items-center gap-xs">
              <CoinPair
                baseAsset={symbolAssets.baseAsset}
                quoteAsset={symbolAssets.quoteAsset}
                pair={tradingPair}
                iconSize="lg"
                showText={true}
                className="text-2xl font-bold"
              />
              <div className="flex flex-col items-start gap-0.5">
                <StatusChip
                  status={dealDisplayStatus(trade) ?? trade.status}
                  tooltip={dealOrderBlockedTooltip(trade)}
                  size="sm"
                  dotOnly={true}
                />
                <TrailingBadge
                  mode={trade.trailingMode}
                  level={trade.trailingLevel}
                  quoteAsset={symbolAssets.quoteAsset}
                />
                <DealClosedOutsideBadge deal={trade} />
              </div>
            </div>

            <div className="flex items-center gap-xs">
              <BotTypeChip
                botType={botTypeForChip}
                size="xs"
                chipStyle="solid"
              />
              <StrategyChip
                strategy={trade.strategy}
                size="xs"
                chipStyle="solid"
              />
              {trade.botId &&
                (trade.type === 'DCA' || trade.type === 'Combo') && (
                  <Slot
                    name="deal.badges"
                    dealId={trade.id}
                    botId={trade.botId}
                    botType={trade.type === 'Combo' ? 'combo' : 'dca'}
                  />
                )}
            </div>

            {/* Bot Name */}
            {trade.botName && (
              <div className="flex items-center gap-xs text-sm font-medium text-muted-foreground truncate">
                {trade.botName}
                {/* No bot-page link for terminal deals — they stay in the
                    terminal. */}
                {trade.botId &&
                  botTypeForChip !== BotTypesEnum.terminal &&
                  !trade.terminal && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        window.open(
                          withDealDeepLink(
                            buildBotViewRoute(botTypeForChip, trade.botId),
                            trade.id
                          ),
                          '_blank'
                        );
                      }}
                      className="p-1 rounded hover:bg-muted/30"
                      title="Open in new tab"
                    >
                      <ExternalLink className="w-4 h-4 text-muted-foreground" />
                    </button>
                  )}
              </div>
            )}
          </div>

          {/* P&L Display */}
          <div className="grid grid-cols-2 gap-xs">
            {/* Realized P&L Box */}
            {!trade.active && isDealProfitUnknown(trade) && (
              <div className="p-1 rounded-md border text-center bg-muted/30 border-border">
                <div className="text-xs text-muted-foreground">Realized</div>
                <DealProfitUnknown className="text-sm font-semibold" />
              </div>
            )}
            {!trade.active && !isDealProfitUnknown(trade) && (
              <div
                className={`p-1 rounded-md border text-center ${
                  (trade.profit?.totalUsd || 0) < 0
                    ? 'bg-loss/10 border-loss/20'
                    : 'bg-profit/10 border-profit/20'
                }`}
              >
                <div className="text-xs text-muted-foreground">Realized</div>
                <div
                  className={`text-sm font-semibold ${
                    (trade.profit?.totalUsd || 0) < 0
                      ? 'text-loss'
                      : 'text-profit'
                  }`}
                >
                  {realizedProfitDisplay}
                </div>
              </div>
            )}
            {/* Unrealized P&L Box */}
            {trade.active && (
              <div
                className={`p-1 rounded-md border text-center ${
                  openUnrealized < 0
                    ? 'bg-loss/10 border-loss/20'
                    : 'bg-profit/10 border-profit/20'
                }`}
              >
                <div className="text-xs text-muted-foreground">Unrealized</div>
                <div
                  className={`text-sm font-semibold ${
                    openUnrealized < 0 ? 'text-loss' : 'text-profit'
                  }`}
                >
                  <PendingLiveValue pending={trade.unrealizedPending}>
                    {unrealizedProfitDisplay}
                  </PendingLiveValue>
                </div>
              </div>
            )}
            {/* Funding Fees Box (only when funding has accrued) */}
            {!!trade.funding?.totalUsd && (
              <div
                className={`p-1 rounded-md border text-center ${
                  trade.funding.totalUsd < 0
                    ? 'bg-loss/10 border-loss/20'
                    : 'bg-profit/10 border-profit/20'
                }`}
              >
                <div className="text-xs text-muted-foreground">Funding</div>
                <div
                  className={`text-sm font-semibold ${
                    trade.funding.totalUsd < 0 ? 'text-loss' : 'text-profit'
                  }`}
                >
                  {fundingDisplay}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Exchange and Avg Price Section */}
        <div className="space-y-sm">
          <div className="flex items-center justify-between">
            <ExchangeChip
              exchangeId={trade.exchangeUUID || trade.exchange}
              size="xs"
              chipStyle="ghost"
            />
            <div className="text-right">
              <div className="text-sm text-muted-foreground">
                {avgPriceLabel}
              </div>
              <div className="font-medium">{avgPriceDisplay}</div>
            </div>
          </div>
          {/* Additional Info Section */}
          <div className="grid grid-cols-2 gap-md pt-2 border-t border-border">
            <div>
              <div className="text-xs text-muted-foreground">
                {initialPriceLabel}
              </div>
              <div className="text-sm font-medium">{initialPriceDisplay}</div>
            </div>

            <div>
              <div className="text-xs text-muted-foreground">Current Price</div>
              <div className="text-sm font-medium">
                {currentPriceDisplay !== null ? (
                  currentPriceDisplay
                ) : (
                  <span className="text-muted-foreground">Loading...</span>
                )}
              </div>
            </div>
          </div>{' '}
          {/* Creation Time */}
          {trade.createdTime && (
            <div className="pt-2 border-t border-border mt-2">
              <div className="text-xs text-muted-foreground">Created</div>
              <div className="text-sm font-medium">
                {trade.createdTime.toLocaleDateString()} at{' '}
                {trade.createdTime.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>
          )}
        </div>
      </>
    );
  }
);

export const TradeCard: React.FC<TradeCardProps> = React.memo((props) => {
  const { trade, onClick, className, enableEnhancedView, showTradeDrawer } =
    useMemo(
      () => ({
        trade: props.trade,
        onClick: props.onClick,
        className: props.className,
        privacyMode: props.privacyMode ?? false,
        enableEnhancedView: props.enableEnhancedView ?? false,
        showTradeDrawer: props.showTradeDrawer ?? false,
      }),
      [props]
    );
  // Helper function to extract base and quote assets from symbol
  const getSymbolAssets = useCallback(
    (
      symbol: string | { symbol: string; baseAsset: string; quoteAsset: string }
    ) => {
      if (typeof symbol === 'object' && symbol.baseAsset && symbol.quoteAsset) {
        return {
          baseAsset: symbol.baseAsset,
          quoteAsset: symbol.quoteAsset,
          symbolString: symbol.symbol,
        };
      }

      // Fallback for string symbols
      const symbolString = typeof symbol === 'string' ? symbol : '';

      const { baseAsset: parsedBase, quoteAsset: parsedQuote } =
        extractPairAssets(symbolString);
      const baseAsset = parsedBase;
      const quoteAsset = parsedQuote || 'USDT';

      return {
        baseAsset,
        quoteAsset,
        symbolString,
      };
    },
    []
  );

  const symbolAssets = useMemo(
    () => getSymbolAssets(trade.symbol),
    [trade.symbol, getSymbolAssets]
  );
  const tradingPair = useMemo(
    () => formatTradingPair(symbolAssets.symbolString),
    [symbolAssets.symbolString]
  );
  // State for current market price
  const [currentPrice, setCurrentPrice] = useState<number | null>(null);

  // Subscribe to price updates to get current market price. Match the deal's
  // own exchange first (another venue's ticker is a different price) and only
  // set state when the price actually moved.
  const tradeSymbol =
    typeof trade.symbol === 'string' ? trade.symbol : trade.symbol.symbol;
  const tradeExchange = String(trade.exchange ?? '').toLowerCase();
  useEffect(() => {
    const unsubscribe = getLatestPrices(
      (result) => {
        if (result.status === 'OK') {
          let symbolPrice: number | undefined;
          let anyVenue: number | undefined;
          for (const p of result.data) {
            if (p.symbol !== tradeSymbol) continue;
            const ex = String(p.exchange ?? '').toLowerCase();
            if (ex === tradeExchange || ex === 'all') {
              symbolPrice = p.price;
              break;
            }
            if (anyVenue === undefined) anyVenue = p.price;
          }
          const next = symbolPrice ?? anyVenue;
          if (next !== undefined) {
            setCurrentPrice((prev) => (prev === next ? prev : next));
          }
        }
      },
      false // don't load US exchanges
    );

    return () => {
      unsubscribe();
    };
  }, [tradeSymbol, tradeExchange]);
  // Enhanced bot type conversion for better chip compatibility
  const getBotTypeForChip = useCallback((type: string) => {
    const typeMap: Record<string, BotTypesEnum> = {
      DCA: BotTypesEnum.dca,
      Combo: BotTypesEnum.combo,
      'Hedge DCA': BotTypesEnum.hedgeDca,
      'Hedge Combo': BotTypesEnum.hedgeCombo,
      Grid: BotTypesEnum.grid,
      Terminal: BotTypesEnum.terminal,
      // A Signal Bot deal (spec 347) wears the Signal chip.
      Signal: 'signal' as BotTypesEnum,
      dca: BotTypesEnum.dca,
      combo: BotTypesEnum.combo,
      hedgeDca: BotTypesEnum.hedgeDca,
      hedgeCombo: BotTypesEnum.hedgeCombo,
      grid: BotTypesEnum.grid,
      terminal: BotTypesEnum.terminal,
    };
    return typeMap[type] || BotTypesEnum.dca;
  }, []);

  const isLongTrade = useMemo(
    () =>
      trade.strategy?.toUpperCase().includes('LONG') || trade.side === 'BUY',
    [trade.strategy, trade.side]
  );

  // Prices print at the pair's own precision: formatNumber turns anything
  // below 0.01 into exponent notation (8.42e-3).
  const pairsByProvider = useTradingPairsDataStore((s) => s.pairsByProvider);
  const pricePrecision = useMemo(
    () =>
      findTradingPair(pairsByProvider, trade.exchange, tradeSymbol)
        ?.priceAssetPrecision,
    [pairsByProvider, trade.exchange, tradeSymbol]
  );
  const avgPriceValue = useMemo(
    () => trade.avgPrice || trade.entryPrice || 0,
    [trade.avgPrice, trade.entryPrice]
  );
  const avgPriceDisplay = useMemo(
    () =>
      `${formatPairPrice(avgPriceValue, pricePrecision)} ${symbolAssets.quoteAsset}`,
    [avgPriceValue, pricePrecision, symbolAssets.quoteAsset]
  );
  const initialPriceValue = useMemo(
    () => trade.initialPrice || trade.entryPrice || trade.avgPrice || 0,
    [trade.initialPrice, trade.entryPrice, trade.avgPrice]
  );
  const initialPriceDisplay = useMemo(
    () =>
      `${formatPairPrice(initialPriceValue, pricePrecision)} ${symbolAssets.quoteAsset}`,
    [initialPriceValue, pricePrecision, symbolAssets.quoteAsset]
  );
  const currentPriceDisplay = useMemo(
    () =>
      currentPrice !== null
        ? `${formatPairPrice(currentPrice, pricePrecision)} ${symbolAssets.quoteAsset}`
        : null,
    [currentPrice, pricePrecision, symbolAssets.quoteAsset]
  );

  const avgPriceLabel = useMemo(
    () => (isLongTrade ? 'Avg Buy Price' : 'Avg Sell Price'),
    [isLongTrade]
  );
  const initialPriceLabel = useMemo(
    () => (isLongTrade ? 'Initial Buy Price' : 'Initial Sell Price'),
    [isLongTrade]
  );
  const tradeType = useMemo(
    () => getBotTypeForChip(trade.type),
    [getBotTypeForChip, trade.type]
  );
  const orderBlocked = activeDealOrderBlock(trade);
  const cardContent = useMemo(
    () => (
      <>
        {/* Above the numbers, because when a deal has never opened the numbers
            are all zero and the reason is the only thing worth reading. */}
        <DealStartBlockedNotice
          startBlocked={trade.startBlocked}
          className="mb-2"
        />
        <DealOrderBlockedNotice orderBlocked={orderBlocked} className="mb-2" />
        {enableEnhancedView ? (
          <EnhancedCard
            {...props}
            tradingPair={tradingPair}
            symbolAssets={symbolAssets}
            botTypeForChip={tradeType}
            isLongTrade={isLongTrade}
            avgPriceLabel={avgPriceLabel}
            avgPriceDisplay={avgPriceDisplay}
            initialPriceLabel={initialPriceLabel}
            initialPriceDisplay={initialPriceDisplay}
            currentPriceDisplay={currentPriceDisplay}
            currentPrice={currentPrice}
          />
        ) : (
          <div className="p-md">
            <SimpleCard
              {...props}
              tradingPair={tradingPair}
              symbolAssets={symbolAssets}
              botTypeForChip={tradeType}
              avgPriceLabel={avgPriceLabel}
              avgPriceDisplay={avgPriceDisplay}
              initialPriceLabel={initialPriceLabel}
              initialPriceDisplay={initialPriceDisplay}
              currentPriceDisplay={currentPriceDisplay}
            />
          </div>
        )}
      </>
    ),
    [
      trade.startBlocked,
      orderBlocked,
      enableEnhancedView,
      props,
      tradingPair,
      symbolAssets,
      tradeType,
      isLongTrade,
      avgPriceLabel,
      avgPriceDisplay,
      initialPriceLabel,
      initialPriceDisplay,
      currentPriceDisplay,
      currentPrice,
    ]
  );

  const cardComponent = useMemo(
    () => (
      <Card
        className={cn(
          'cursor-pointer transition-all duration-200 hover:shadow-md hover:border-primary/20 group/card max-w-[400px]',
          className
        )}
        position={1}
        onClick={onClick}
      >
        {cardContent}
      </Card>
    ),
    [cardContent, className, onClick]
  );

  // Wrap with TradeDetailDrawer if enabled (with chart on left, details on right)
  if (showTradeDrawer) {
    return <TradeDetailDrawer trade={trade}>{cardComponent}</TradeDetailDrawer>;
  }

  return cardComponent;
});
