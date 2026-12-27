import { useMemo } from 'react';

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { ExchangeIntervals, type ExchangeEnum } from '@/types';
import type { TradeChartPoint, TransformedTrade } from '@/types/dcaDeal';
import { requestCandles } from '@/utils/tradingView/historyApi';
import type { CandleResponse } from '@/utils/tradingView/types';
import { removePaperPrefix } from '@/utils/exchangeUtils';

/** One candle of the card chart (`price` = its close) at its open time `ts`
 *  (ms). The live tail point has no OHLC: it only ends the axis at `now`. */
export interface DealPricePoint extends TradeChartPoint {
  ts: number;
  ohlc: { open: number; high: number; low: number; close: number } | null;
}

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

/** Most candles one card shows. At card width (~250 px plot) that leaves
 *  ~4 px per candle: a readable body and wick, and a small request. */
const TARGET_CANDLES = 60;

/** Shortest window the card shows, so a deal opened a minute ago still has a
 *  line to look at. */
const MIN_WINDOW_MS = 30 * MIN_MS;

// Neighbours are at most 3x apart, so a window always gets 20+ candles. Weekly
// is the exception (7x), so daily runs to twice the usual count before it.
const INTERVALS: {
  interval: ExchangeIntervals;
  ms: number;
  max?: number;
}[] = [
  { interval: ExchangeIntervals.oneM, ms: MIN_MS },
  { interval: ExchangeIntervals.threeM, ms: 3 * MIN_MS },
  { interval: ExchangeIntervals.fiveM, ms: 5 * MIN_MS },
  { interval: ExchangeIntervals.fifteenM, ms: 15 * MIN_MS },
  { interval: ExchangeIntervals.thirtyM, ms: 30 * MIN_MS },
  { interval: ExchangeIntervals.oneH, ms: HOUR_MS },
  { interval: ExchangeIntervals.twoH, ms: 2 * HOUR_MS },
  { interval: ExchangeIntervals.fourH, ms: 4 * HOUR_MS },
  { interval: ExchangeIntervals.eightH, ms: 8 * HOUR_MS },
  { interval: ExchangeIntervals.oneD, ms: DAY_MS, max: 2 * TARGET_CANDLES },
  { interval: ExchangeIntervals.oneW, ms: 7 * DAY_MS },
];

/** Zoom-in windows, longest first. Level 0 is always the whole deal. */
const ZOOM_WINDOWS_MS = [
  90 * DAY_MS,
  30 * DAY_MS,
  7 * DAY_MS,
  DAY_MS,
  4 * HOUR_MS,
  HOUR_MS,
];

function windowName(ms: number): string {
  return ms >= DAY_MS
    ? `${Math.round(ms / DAY_MS)}D`
    : `${Math.round(ms / HOUR_MS)}H`;
}

/** Finest interval that keeps the window under its candle limit. */
export function pickInterval(windowMs: number): {
  interval: ExchangeIntervals;
  ms: number;
  max?: number;
} {
  return (
    INTERVALS.find((i) => windowMs / i.ms <= (i.max ?? TARGET_CANDLES)) ??
    INTERVALS[INTERVALS.length - 1]
  );
}

/**
 * The windows a card can zoom through for a deal of this age: the whole deal,
 * then each fixed window clearly shorter than it.
 */
export function dealZoomWindows(ageMs: number): number[] {
  const full = Math.max(ageMs, MIN_WINDOW_MS);
  return [full, ...ZOOM_WINDOWS_MS.filter((w) => w < full * 0.75)];
}

/**
 * Fetches the deal's price history and shapes it into the points the card's
 * sparkline draws, with a live `now` point from `currentPrice` at the end.
 *
 * - `zoom` picks the window (0 = the whole deal, higher = a shorter recent
 *   window from {@link dealZoomWindows}); the candle size follows the window so
 *   every zoom level gets about {@link TARGET_CANDLES} points.
 * - `enabled` lets the card hold the request until it is on screen.
 * - Start and end are rounded to the candle size, so cards on the same pair
 *   share one request, and the refresh rate follows the candle size (the live
 *   `now` point keeps the line's end current in between).
 */
export function useDealPriceHistory(
  /** The deal, or anything with a pair, an exchange and a start time (a grid
   *  bot's chart covers its life the same way). */
  trade: Pick<TransformedTrade, 'symbol' | 'exchange' | 'created'>,
  currentPrice: number | null,
  { zoom = 0, enabled = true }: { zoom?: number; enabled?: boolean } = {}
): {
  priceData: DealPricePoint[];
  isLoading: boolean;
  windowStart: number;
  windowEnd: number;
  intervalMs: number;
  zoomLevels: number;
  /** Short name of the shown window ("All", "7D", "4H"). */
  windowLabel: string;
} {
  const symbol =
    typeof trade.symbol === 'string' ? trade.symbol : trade.symbol.symbol;
  const exchange = removePaperPrefix(trade.exchange as ExchangeEnum);

  const now = Date.now();
  const created = trade.created || now - DAY_MS;
  const windows = dealZoomWindows(now - created);
  const level = Math.min(Math.max(zoom, 0), windows.length - 1);
  const windowMs = windows[level];
  const {
    interval,
    ms: intervalMs,
    max: maxCandles = TARGET_CANDLES,
  } = pickInterval(windowMs);

  // What the card shows: from the candle the deal opened in (whole deal) or
  // the last `windowMs` (zoomed).
  const shownFrom =
    level === 0 ? Math.min(created, now - windowMs) : now - windowMs;
  const startAt = Math.floor(shownFrom / intervalMs) * intervalMs;

  // What it fetches: the last `maxCandles` (+2) candles of this pair and
  // interval, ending at the current candle. That range does not depend on the
  // deal, so every card on the same pair and candle size shares one request,
  // and the key only moves once per candle.
  const endAt = Math.ceil(now / intervalMs) * intervalMs;
  const fetchFrom = endAt - (maxCandles + 2) * intervalMs;

  const isIntraday = windowMs <= 2 * DAY_MS;
  const refreshMs = Math.min(Math.max(intervalMs, 60_000), 15 * 60_000);

  const { data, isLoading } = useQuery({
    queryKey: ['dealCandles', exchange, symbol, interval, endAt],
    queryFn: () =>
      requestCandles({
        symbol,
        exchange,
        type: interval,
        startAt: String(fetchFrom),
        endAt: String(endAt),
        limit: maxCandles + 2,
      }),
    staleTime: refreshMs,
    refetchInterval: refreshMs,
    // Zooming keeps the previous line on screen until the new one arrives.
    placeholderData: keepPreviousData,
    enabled: enabled && Boolean(symbol && exchange),
  });

  const priceData = useMemo<DealPricePoint[]>(() => {
    const candles: CandleResponse[] = data ?? [];
    const points: DealPricePoint[] = [];
    for (const c of candles) {
      const ts = Number(c.time);
      const price = Number(c.close);
      const open = Number(c.open);
      const high = Number(c.high);
      const low = Number(c.low);
      if (
        !Number.isFinite(ts) ||
        !Number.isFinite(price) ||
        price <= 0 ||
        !(open > 0 && high > 0 && low > 0)
      ) {
        continue;
      }
      // The shared range reaches back before this deal (and a kept-previous
      // result from another zoom level may too): keep only what is shown.
      if (ts < startAt) continue;
      const date = new Date(ts);
      const time = isIntraday
        ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
      points.push({ time, price, ts, ohlc: { open, high, low, close: price } });
    }

    if (typeof currentPrice === 'number' && Number.isFinite(currentPrice)) {
      const last = points[points.length - 1];
      // The newest candle is still forming: move its close (and range) to the
      // live price so it matches the price shown on the card.
      if (last?.ohlc && now < last.ts + intervalMs) {
        last.ohlc = {
          ...last.ohlc,
          close: currentPrice,
          high: Math.max(last.ohlc.high, currentPrice),
          low: Math.min(last.ohlc.low, currentPrice),
        };
        last.price = currentPrice;
      }
      points.push({
        time: 'now',
        price: currentPrice,
        // The axis ends at the later of now and the end of the forming
        // candle, so that candle is drawn whole.
        ts: Math.max(now, last?.ohlc ? last.ts + intervalMs : 0),
        ohlc: null,
      });
    }

    return points;
    // `now` is read on every render; the memo only needs to follow the data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, currentPrice, isIntraday, startAt, intervalMs]);

  return {
    priceData,
    isLoading,
    windowStart: startAt,
    // The last point (the live tail) ends the axis. Read from the memoised
    // data, not the clock, so a re-render without new data keeps the same
    // axis and the card does not rebuild its rows.
    windowEnd: priceData.length ? priceData[priceData.length - 1].ts : endAt,
    intervalMs,
    zoomLevels: windows.length,
    windowLabel: level === 0 ? 'All' : windowName(windowMs),
  };
}
