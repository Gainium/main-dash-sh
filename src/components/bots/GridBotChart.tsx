/* eslint-disable spacing/no-hardcoded-font-size */
import React, { useCallback, useMemo, useState } from 'react';
import {
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { DealAxisBreaks } from '@/components/trades/DealAxisBreaks';
import { DealCandles } from '@/components/trades/DealCandles';
import { DealFillMarker } from '@/components/trades/DealFillMarker';
import {
  ChartControls,
  ReferenceLineLabel,
} from '@/components/trades/chartParts';
import { formatAxisPrice } from '@/utils/trades/formatAxisPrice';
import { useChartColors } from '@/hooks/useChartColors';
import { useDealPriceHistory } from '@/hooks/useDealPriceHistory';
import { useGraphQL } from '@/hooks/useGraphQL';
import { useInViewOnce } from '@/hooks/useInViewOnce';
import { useLivePairPrice } from '@/hooks/useLatestPrices';
import { useShareContext } from '@/hooks/useShareContext';
import { botQueries } from '@/lib/api/GraphQLQueries-bot-queries';
import { useChartFillMarkerStore } from '@/stores/chartFillMarkerStore';
import { BotTypesEnum, type GridTrailingState, type OrderData } from '@/types';
import { axisBreaks, brokenScale } from '@/utils/trades/axisBreak';
import { candleAxis } from '@/utils/trades/candleAxis';
import {
  buildDealChartRows,
  typicalFillNotional,
  type DealChartRow,
} from '@/utils/trades/dealChartSeries';
import {
  gridChartLines,
  labelledLines,
  type GridChartLine,
  type GridLineKind,
  type GridLineSettings,
} from '@/utils/bots/gridChartLines';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fill markers are drawn on windows up to about a day: over a grid's whole
 *  life they would hide the candles. */
const FILLS_MAX_WINDOW_MS = DAY_MS * 1.1;

/** Most fills one card asks for (newest first). */
const FILLS_PAGE = 500;

/** Most open orders one card asks for: every level of a large grid. */
const OPEN_PAGE = 500;

const ORDERS_REFRESH_MS = 60_000;

interface OrderLevelsData {
  orders?: OrderData[];
  total?: number;
}

export interface GridBotChartBot {
  id: string;
  exchange: string;
  pair: string;
  /** When the bot was created (ms, or anything `Date` reads). */
  created?: number | string | Date | null;
  status?: string;
  lastPrice?: number | string | null;
  settings: GridLineSettings;
  /** Main-app spec 430: the grid's trailing moves, drawn where they happened. */
  gridTrailing?: GridTrailingState | null;
}

/** Orders of one status for the card, with only the fields it draws. */
function useGridOrders(
  botId: string,
  status: 'NEW' | 'FILLED',
  pageSize: number,
  enabled: boolean
): OrderData[] {
  const { shareId } = useShareContext();
  const gql = useMemo(
    () =>
      botQueries.getBotOrderLevels({
        id: botId,
        type: BotTypesEnum.grid,
        status,
        pageSize,
        ...(shareId ? { shareId } : {}),
      }),
    [botId, status, pageSize, shareId]
  );
  const result = useGraphQL<OrderLevelsData>('gridCardOrders', gql, {
    enabled: enabled && !!botId,
    shareId,
    staleTime: ORDERS_REFRESH_MS,
    refetchInterval: ORDERS_REFRESH_MS,
  });
  return useMemo(
    () =>
      result.data?.status === 'OK'
        ? ((result.data.data as OrderLevelsData)?.orders ?? [])
        : [],
    [result.data]
  );
}

/**
 * The grid bot card's candle chart: the pair over the bot's life (zoomable),
 * the grid's range, a price-triggered TP / SL, the next buy and sell, and the
 * bot's fills once zoomed in to about a day.
 */
export function GridBotChart({ bot }: { bot: GridBotChartBot }) {
  const colors = useChartColors();
  const [chartRef, inView] = useInViewOnce();
  const [zoom, setZoom] = useState(0);
  const [fullRange, setFullRange] = useState(false);

  const isRunning = bot.status !== 'closed' && bot.status !== 'archive';
  const live = useLivePairPrice(bot.exchange, bot.pair).price;
  const lastPrice = Number(bot.lastPrice);
  const currentPrice =
    live ?? (Number.isFinite(lastPrice) && lastPrice > 0 ? lastPrice : null);

  const created = useMemo(() => {
    const t = bot.created ? new Date(bot.created).getTime() : NaN;
    return Number.isFinite(t) ? t : undefined;
  }, [bot.created]);
  const source = useMemo(
    () => ({ symbol: bot.pair, exchange: bot.exchange, created }),
    [bot.pair, bot.exchange, created]
  );
  const {
    priceData,
    isLoading,
    windowStart,
    windowEnd,
    intervalMs,
    zoomLevels,
    windowLabel,
  } = useDealPriceHistory(source, currentPrice, { zoom, enabled: inView });

  const showFills = windowEnd - windowStart <= FILLS_MAX_WINDOW_MS;
  const openOrders = useGridOrders(
    bot.id,
    'NEW',
    OPEN_PAGE,
    inView && isRunning
  );
  const fills = useGridOrders(
    bot.id,
    'FILLED',
    FILLS_PAGE,
    inView && showFills
  );
  const shownFills = showFills ? fills : EMPTY_ORDERS;

  const lines = useMemo(
    () => gridChartLines({ settings: bot.settings, openOrders }),
    [bot.settings, openOrders]
  );

  // Spec 430: one marker per move inside the window (latest 20, so a grid that
  // trailed a long rally does not paint the card amber).
  const trailMoves = useMemo(
    () =>
      (bot.gridTrailing?.history ?? [])
        .filter((m) => m.at >= windowStart && m.at <= windowEnd)
        .slice(-20),
    [bot.gridTrailing?.history, windowStart, windowEnd]
  );

  const intraday = windowEnd - windowStart <= 2 * DAY_MS;
  const chartData = useMemo<DealChartRow[]>(
    () =>
      buildDealChartRows({
        priceData,
        orders: shownFills,
        isLong: true,
        intervalMs,
        windowStart,
        entryPrice: 0,
        tpPrice: null,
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
      }),
    [priceData, shownFills, intervalMs, windowStart, intraday]
  );
  const fillReference = useMemo(
    () => typicalFillNotional(shownFills),
    [shownFills]
  );
  const fillSizeByValue = useChartFillMarkerStore((s) => s.sizeByValue);

  const xAxis = useMemo(
    () =>
      candleAxis(
        priceData.filter((p) => p.ohlc).map((p) => p.ts),
        intervalMs,
        windowEnd
      ),
    [priceData, intervalMs, windowEnd]
  );
  const formatXTick = useCallback(
    (x: number, index: number) => {
      const label = (at: number) => {
        const ts = xAxis.tickTime(at);
        if (ts === null) return 'now';
        const d = new Date(ts);
        return intraday
          ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      };
      // Two ticks on the same day: name it once.
      const text = label(x);
      return index > 0 && text === label(xAxis.ticks[index - 1]) ? '' : text;
    },
    [xAxis, intraday]
  );

  // Y axis: the candles and every line, with a far line's empty stretch cut
  // out (the deal card's rule) unless the user opened the full range.
  const { yMin, yMax, scale, yTicks, canCut, labelled } = useMemo(() => {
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
    const levels = lines.map((l) => l.price);
    const all = [...candle, ...levels];
    if (all.length === 0) {
      return {
        yMin: 0,
        yMax: 1,
        scale: brokenScale([], 0),
        yTicks: [0, 1],
        canCut: false,
        labelled: new Set<GridLineKind>(),
      };
    }
    const top = Math.max(...all);
    const bottom = Math.min(...all);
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
    const pad = span > 0 ? span * 0.08 : Math.max(Math.abs(hi) * 0.02, 1e-9);
    let yMin = lo - pad;
    const yMax = hi + pad;
    if (lo >= 0 && yMin < 0) yMin = 0;

    const labelled = labelledLines(lines, scale.toAxis, yMax - yMin);
    const lineYs = lines
      .filter((l) => labelled.has(l.kind))
      .map((l) => scale.toAxis(l.price));
    const near = (yMax - yMin) * 0.09;
    const nearLine = (yMax - yMin) * 0.22;
    const steps = 4;
    const yTicks = Array.from(
      { length: steps + 1 },
      (_, i) => yMin + ((yMax - yMin) * i) / steps
    ).filter(
      (t) =>
        !scale.gaps.some((g) => t > g.start - near && t < g.end + near) &&
        !lineYs.some((y) => Math.abs(t - y) < nearLine)
    );
    return {
      yMin,
      yMax,
      scale,
      yTicks,
      canCut: cuts.length > 0,
      labelled,
    };
  }, [chartData, lines, fullRange]);

  const pctToReach = (price: number): string | null => {
    if (currentPrice === null || !(currentPrice > 0)) return null;
    const pct = ((price - currentPrice) / currentPrice) * 100;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
  };
  const lineStyle = (
    kind: GridLineKind
  ): { color: string; width: number; dash: string; opacity: number } => {
    switch (kind) {
      case 'tp':
        return { color: colors.success, width: 2, dash: 'none', opacity: 1 };
      case 'sl':
        return {
          color: colors.destructive,
          width: 2,
          dash: 'none',
          opacity: 1,
        };
      case 'sell':
        return {
          color: colors.destructive,
          width: 1,
          dash: '4 3',
          opacity: 0.85,
        };
      case 'buy':
        return { color: colors.success, width: 1, dash: '4 3', opacity: 0.85 };
      case 'trailUp':
      case 'trailDown':
        return {
          color: 'var(--color-warning, #f59e0b)',
          width: 1,
          dash: '6 4',
          opacity: 0.9,
        };
      default:
        return {
          color: 'var(--color-muted-foreground)',
          width: 1.5,
          dash: '2 3',
          opacity: 0.9,
        };
    }
  };

  const hasPriceData = priceData.length > 0;
  // Kept while zoomed in on a closed market's empty window, to zoom back out.
  const showControls =
    (hasPriceData && (zoomLevels > 1 || canCut)) || zoom > 0;

  return (
    <div
      ref={chartRef}
      className="h-32 mb-4 relative [&_.recharts-surface:focus:not(:focus-visible)]:outline-none [&_.recharts-wrapper:focus:not(:focus-visible)]:outline-none"
    >
      {hasPriceData ? (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{
              top: showControls ? 26 : 10,
              right: 6,
              left: 2,
              bottom: 10,
            }}
          >
            <DealAxisBreaks
              gaps={scale.gaps}
              onExpand={() => setFullRange(true)}
            />
            {/* Least important first, so TP / SL draw on top. */}
            {[...lines].reverse().map((l: GridChartLine) => {
              const st = lineStyle(l.kind);
              return (
                <ReferenceLine
                  key={l.kind}
                  y={scale.toAxis(l.price)}
                  stroke={st.color}
                  strokeWidth={st.width}
                  strokeDasharray={st.dash}
                  strokeOpacity={st.opacity}
                  label={
                    labelled.has(l.kind) ? (
                      <ReferenceLineLabel
                        priceText={formatAxisPrice(l.price)}
                        pctText={pctToReach(l.price)}
                        name={l.name}
                        color={st.color}
                      />
                    ) : undefined
                  }
                />
              );
            })}

            {trailMoves.map((m) => (
              <ReferenceLine
                key={`trail-${m.at}`}
                x={xAxis.toX(m.at)}
                stroke="var(--color-warning, #f59e0b)"
                strokeOpacity={0.35}
                strokeDasharray="2 3"
                label={{
                  value: m.dir === 'up' ? '↑' : '↓',
                  position: 'insideTop',
                  fill: 'var(--color-warning, #f59e0b)',
                  fontSize: 10,
                }}
              />
            ))}

            <DealCandles
              rows={chartData}
              toX={xAxis.toX}
              toAxis={scale.toAxis}
              padLeft={6}
              padRight={6}
              upColor={colors.success}
              downColor={colors.destructive}
            />

            {/* Animation stays off on every series: recharts' animation
                sets state from its unmount cleanup, and a batch of cards
                unmounting mid-animation crashes with React #185. */}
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

            {(['buy', 'sell'] as const).map((side) => (
              <Line
                key={side}
                type="linear"
                dataKey={(r: DealChartRow) => {
                  const v = side === 'buy' ? r.buyMarker : r.sellMarker;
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
                if (!active || !payload || payload.length === 0) return null;
                const row = payload[0]?.payload as DealChartRow | undefined;
                if (!row) return null;
                const fillLines = (
                  [
                    ['Bought', row.buy, colors.success],
                    ['Sold', row.sell, colors.destructive],
                  ] as const
                ).filter(([, g]) => g);
                if (row.price === null && fillLines.length === 0) return null;
                return (
                  <div className="rounded-md bg-popover text-popover-foreground shadow-lg px-2.5 py-1.5 text-xs">
                    <div className="text-[10px] text-muted-foreground">
                      {row.time}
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
                        <span className="text-muted-foreground">Price</span>
                        <span className="font-medium tabular-nums">
                          {formatAxisPrice(row.price)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              }}
            />

            <XAxis
              dataKey={(r: DealChartRow) => xAxis.toX(r.ts)}
              type="number"
              scale="linear"
              domain={xAxis.domain}
              allowDataOverflow
              padding={{ left: 6, right: 6 }}
              ticks={xAxis.ticks}
              tickFormatter={formatXTick}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }}
              height={20}
            />
            <YAxis
              domain={[yMin, yMax]}
              ticks={yTicks}
              interval={0}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }}
              tickFormatter={(value) => formatAxisPrice(scale.fromAxis(value))}
              width={44}
            />
          </ComposedChart>
        </ResponsiveContainer>
      ) : isLoading || !inView ? (
        <div className="h-full rounded bg-muted/30 animate-pulse" />
      ) : (
        <div className="h-full flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded">
          Chart data unavailable
        </div>
      )}
      {showControls && (
        <ChartControls
          zoom={zoom}
          setZoom={setZoom}
          zoomLevels={zoomLevels}
          windowLabel={windowLabel}
          canCut={canCut}
          fullRange={fullRange}
          setFullRange={setFullRange}
        />
      )}
    </div>
  );
}

const EMPTY_ORDERS: OrderData[] = [];
