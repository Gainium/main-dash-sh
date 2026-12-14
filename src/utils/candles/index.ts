import {
  ExchangeEnum,
  ExchangeIntervals,
  intervalMap,
  timeIntervalMap,
} from '@/types';
import { removePaperPrefix } from '@/utils/exchangeUtils';
import { handleError } from '@/utils/indexedDb';
import { requestCandles } from '@/utils/tradingView/historyApi';
import { type Bar, type PeriodParams } from '@/utils/tradingView/types';
import logger from '../../lib/loggerInstance';
import {
  DBCredentials,
  readRange,
  writeBars,
  type CandleSeriesInfo,
} from './db';

type GetCandlesInput = {
  symbol: string;
  interval: ExchangeIntervals;
  period: PeriodParams;
  baseAsset: string;
  quoteAsset: string;
  updateProgress?:
    | ((value: number, text: string, step?: number) => void)
    | undefined;
  index?: number | undefined;
  total?: number | undefined;
  handleErrorByCandles?: ((msg: string) => void) | undefined;
  // Aborted when the user switches exchange/pair while a slow load is still
  // in flight, so we stop paginating and cancel the pending fetch.
  signal?: AbortSignal | undefined;
  // Set by backtests: skip the range before where the venue's history is
  // known to begin. Without it a pair listed after the window starts had
  // its empty pre-listing range paged again on every run.
  backtest?: boolean | undefined;
};

type ExchangeFetch = {
  bars: Bar[];
  // The venue answered at least the first whole page with nothing.
  emptyHead: boolean;
  // A request failed, or the load stopped before the end of the range.
  failed: boolean;
};

// The IndexedDB cache is an optimisation, never a dependency: an open or
// transaction that never settles (a blocked upgrade, a wedged browser store)
// must not hold up the candles the caller is waiting for — a chart's getBars
// awaits this whole path. Past this bound a read counts as a cache miss and a
// write is left to finish in the background.
export const CANDLE_CACHE_IO_TIMEOUT_MS = 5_000;

const TIMED_OUT = Symbol('timedOut');

const withinCacheBudget = <T>(
  work: Promise<T>
): Promise<T | typeof TIMED_OUT> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), CANDLE_CACHE_IO_TIMEOUT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
};

class Candles {
  private exchangeName: ExchangeEnum;

  private _stop = false;

  constructor(exchange: ExchangeEnum) {
    this.exchangeName = removePaperPrefix(exchange);
  }

  public set stop(value: boolean) {
    this._stop = value;
  }

  private async handleError(error: string) {
    handleError(error, DBCredentials.store);
  }

  private getId(symbol: string, interval: ExchangeIntervals) {
    return `${symbol}@${interval}@${this.exchangeName}`;
  }

  private seriesInfo(
    symbol: string,
    interval: ExchangeIntervals,
    baseAsset: string,
    quoteAsset: string
  ): CandleSeriesInfo {
    return {
      id: this.getId(symbol, interval),
      symbol,
      interval,
      exchange: this.exchangeName,
      baseAsset,
      quoteAsset,
    };
  }

  /**
   * Merges newly fetched bars into the cache. Only the chunks those bars fall
   * in are rewritten; the rest of the cached history is not touched.
   */
  private async saveLocal(
    info: CandleSeriesInfo,
    candles: Bar[],
    {
      firstTime,
      historyStart,
      keep,
    }: {
      firstTime: number | undefined;
      historyStart: number | undefined;
      keep: { from: number; to: number };
    }
  ) {
    if (
      !candles.length &&
      firstTime === undefined &&
      historyStart === undefined
    ) {
      return;
    }
    if (this._stop) {
      return;
    }
    try {
      const work = writeBars(info, candles, { firstTime, historyStart, keep });
      // A rejected write that we stopped waiting for must not surface as an
      // unhandled rejection.
      work.catch((e) => {
        const error = (e as Error)?.message || e;
        if (error && `${error}` !== 'QuotaExceededError') {
          this.handleError(`Catch error in save candles ${error}`);
        }
      });
      if ((await withinCacheBudget(work)) === TIMED_OUT) {
        logger.warn(
          `[Candles.saveLocal] Cache write for ${info.id} still pending after ${CANDLE_CACHE_IO_TIMEOUT_MS}ms — not waiting for it`
        );
      }
    } catch {
      // Reported by the catch handler above.
    }
  }

  /**
   * Reads the cached bars in `[from, to]` (ms) — only the chunks that range
   * needs. Omit the range to read the whole series.
   */
  private async getLocal(
    symbol: string,
    interval: ExchangeIntervals,
    from?: number,
    to?: number
  ): Promise<{
    bars: Bar[];
    firstTime?: number | undefined;
    minTime?: number | undefined;
    historyStart?: number | undefined;
    readTimedOut?: boolean;
  }> {
    if (this._stop) {
      return { bars: [] };
    }
    try {
      const id = this.getId(symbol, interval);
      const work = readRange(id, interval, from, to);
      work.catch(() => undefined);
      const value = await withinCacheBudget(work);
      if (value === TIMED_OUT) {
        logger.warn(
          `[Candles.getLocal] Cache read for ${id} still pending after ${CANDLE_CACHE_IO_TIMEOUT_MS}ms — treating it as a miss`
        );
        return { bars: [], readTimedOut: true };
      }
      return value;
    } catch (e) {
      this.handleError(`Catch error in load candles ${(e as Error)?.message}`);
      return { bars: [] };
    }
  }

  /**
   * Get cached candles without making any API calls.
   * Pass `range` (ms) to read only that window; without it the whole cached
   * series is returned.
   */
  async getCachedCandles(
    symbol: string,
    interval: ExchangeIntervals,
    range?: { from: number; to: number }
  ): Promise<{ bars: Bar[]; firstTime?: number | undefined }> {
    const { bars, firstTime } = await this.getLocal(
      symbol,
      interval,
      range?.from,
      range?.to
    );
    return { bars, firstTime };
  }

  async getCandles({
    symbol,
    period,
    interval,
    baseAsset,
    quoteAsset,
    updateProgress,
    index,
    total,
    handleErrorByCandles,
    signal,
    backtest,
  }: GetCandlesInput): Promise<Bar[]> {
    try {
      const step = timeIntervalMap[interval];
      const from = period.from * 1000;
      const to = period.to * 1000;
      // Only the chunks covering the requested range are read.
      const local = await this.getLocal(symbol, interval, from, to);
      let required = local.bars.slice();
      let missed: { from: number; to: number }[] = [];
      // Use the caller's requested range as the max gap we'll fill.
      // This respects what the caller actually needs without arbitrary limits.
      // No fixed cap on top: clipping a gap to its most recent part dropped
      // the start of every backtest longer than the cap, and the next run on
      // the same period downloaded the dropped part again.
      const maxGapMs = to - from;
      let i = 0;
      for (const r of required) {
        if (i !== 0) {
          const gapMs = r.time - required[i - 1].time;
          if (gapMs > step) {
            if (gapMs <= maxGapMs) {
              missed.push({ from: required[i - 1].time, to: r.time });
            } else {
              logger.warn(
                `[Candles.getCandles] Skipping large intra-cache gap of ${(gapMs / 86_400_000).toFixed(0)} days between cached segments for ${symbol}@${interval}. Gap exceeds requested range.`
              );
            }
          }
        }
        i++;
      }
      const requiredIndex: Set<number> = new Set();
      const durationDays = (to - from) / 1000 / 60 / 60 / 24;

      if (!required.length) {
        logger.info(
          `[Candles.getCandles] No cached data, requesting full range: from=${new Date(from).toISOString()} to=${new Date(to).toISOString()} duration=${durationDays.toFixed(1)} days`
        );

        // Warning for large requests
        if (durationDays > 30) {
          console.warn(
            `[Candles.getCandles] WARNING: Requesting ${durationDays.toFixed(1)} days of data! This will take a long time. Stack trace:`,
            new Error().stack
          );
        }

        missed.push({ from, to });
      } else {
        const first = required[0];
        const last = required[required.length - 1];
        // Only fetch earlier data if we don't have data covering the start
        if (first.time > from + step) {
          missed.push({ from, to: first.time });
        }
        // Only fetch later data if we don't have data covering the end
        if (last.time < to - step) {
          missed.push({ from: last.time, to });
        }
      }
      // Only apply firstTime filter for non-TradingView requests (e.g., backtesting).
      // For TradingView scroll-back requests (!firstDataRequest), the cached firstTime
      // may be stale/wrong (set by a countBack-limited initial load that doesn't prove
      // the exchange has no earlier data). Skipping the filter lets the API call happen;
      // if the exchange truly has no data, the API returns empty and TradingView sets noData.
      if (period.firstDataRequest) {
        missed = missed.filter(
          (m) => m.from > (local.firstTime || 0) && m.to > (local.firstTime || 0)
        );
      }
      // Nothing exists before historyStart, so a backtest does not ask again.
      const knownStart = local.historyStart;
      if (backtest && knownStart !== undefined) {
        missed = missed.map((m) => ({
          from: Math.max(m.from, knownStart),
          to: m.to,
        }));
      }

      // Cap each individual gap to maxGapMs (the caller's requested range).
      // Leading/trailing gaps also get capped so we never try to download
      // more data than the caller actually needs.
      missed = missed
        .map((m) => {
          const gapMs = m.to - m.from;
          if (gapMs > maxGapMs) {
            logger.warn(
              `[Candles.getCandles] Capping large gap from ${(gapMs / 86_400_000).toFixed(0)} days to ${(maxGapMs / 86_400_000).toFixed(0)} days for ${symbol}@${interval}`
            );
            // Keep the most recent portion of the gap (closer to `to`)
            return { from: m.to - maxGapMs, to: m.to };
          }
          return m;
        })
        .filter((m) => m.to > m.from);

      const totalSpanDays =
        missed.reduce((sum, m) => sum + (m.to - m.from), 0) /
        1000 /
        60 /
        60 /
        24;
      logger.info(
        `[Candles.getCandles] Missing ranges to fetch: ${missed.length} range(s) | Total span: ${totalSpanDays.toFixed(1)} days | Symbol: ${symbol} | Interval: ${interval}`
      );

      // Critical warning for extremely large requests
      if (totalSpanDays > 365) {
        console.error(
          `[Candles.getCandles] CRITICAL: Requesting ${totalSpanDays.toFixed(0)} days (${(totalSpanDays / 365).toFixed(1)} years) of data! Caller stack:`,
          new Error().stack
        );
      }

      missed.forEach((m, idx) => {
        const rangeDays = (m.to - m.from) / 1000 / 60 / 60 / 24;
        logger.info(
          `[Candles.getCandles] Missing range ${idx + 1}/${missed.length}: from=${new Date(m.from).toISOString()} to=${new Date(m.to).toISOString()} duration=${rangeDays.toFixed(1)} days`
        );
      });

      const toSave: Bar[] = [];
      // The venue answered the start of the window with nothing.
      let emptyFromStart = false;
      // A request failed: a late first bar may be a failed page, not history.
      let anyFailed = false;

      // Background candle downloads are intentionally silent — they are a
      // normal side-effect of opening a bot form, so a toast every time
      // would be noise. Errors are logged at the caller.

      for (const int of missed) {
        if (this._stop || signal?.aborted) {
          return [];
        }
        const result = await this.getCandlesFromExchange({
          symbol,
          period: {
            from: int.from,
            to: int.to,
            countBack: Infinity,
            firstDataRequest: false,
          },
          interval,
          updateProgress,
          index,
          total,
          handleErrorByCandles,
          ...(signal ? { signal } : {}),
        });
        if (int.from === from && result.emptyHead && !result.failed) {
          emptyFromStart = true;
        }
        anyFailed ||= result.failed;
        for (const d of result.bars) {
          if (!requiredIndex.has(d.time)) {
            required.push(d);
            toSave.push(d);
            requiredIndex.add(d.time);
          }
        }
        if (this._stop || signal?.aborted) {
          return [];
        }
      }

      // Refill interior gaps left by partial, end-anchored responses.
      // Some exchange candle endpoints — notably Bybit — return only the
      // TAIL of a requested window when the server-side cache for that range
      // is cold: the head of each window is silently dropped. The forward
      // pagination above advances past those dropped heads without
      // re-requesting them, so a single pass can leave large interior gaps
      // (observed: ~25% coverage on a cold Bybit fine-timeframe range vs 100%
      // on Binance). That systematically starves consumers needing a full
      // series — most visibly backtests, where a sparsely-covered Bybit run
      // diverges wildly from a fully-covered Binance run for the identical
      // strategy (community #4919, "Backtests results are wrong"). Detect the
      // residual interior gaps and refill them with bounded retries; each pass
      // targets smaller ranges the endpoint honors from the start and warms
      // the server cache. When the series is already contiguous (the healthy
      // path — Binance, or a warm cache) findGaps returns nothing and this
      // loop makes no requests, so it is a no-op there.
      const findGaps = (bars: Bar[]): { from: number; to: number }[] => {
        const sorted = bars
          .filter((b) => b.time >= from && b.time <= to)
          .sort((a, b) => a.time - b.time);
        const gaps: { from: number; to: number }[] = [];
        for (let g = 1; g < sorted.length; g++) {
          if (sorted[g].time - sorted[g - 1].time > step) {
            gaps.push({ from: sorted[g - 1].time, to: sorted[g].time });
          }
        }
        return gaps;
      };
      const MAX_REFILL_PASSES = 8;
      for (let pass = 0; pass < MAX_REFILL_PASSES; pass++) {
        if (this._stop || signal?.aborted) {
          break;
        }
        const gaps = findGaps(required);
        if (!gaps.length) {
          break;
        }
        const beforeCount = required.length;
        for (const g of gaps) {
          if (this._stop || signal?.aborted) {
            break;
          }
          const { bars: refill, failed: refillFailed } =
            await this.getCandlesFromExchange({
              symbol,
              period: {
                from: g.from,
                to: g.to,
                countBack: Infinity,
                firstDataRequest: false,
              },
              interval,
              updateProgress,
              index,
              total,
              handleErrorByCandles,
              ...(signal ? { signal } : {}),
            });
          anyFailed ||= refillFailed;
          for (const d of refill) {
            if (!requiredIndex.has(d.time)) {
              required.push(d);
              toSave.push(d);
              requiredIndex.add(d.time);
            }
          }
        }
        // No new bars closed any gap → the remaining gaps are genuinely
        // absent upstream (pre-listing, exchange downtime). Stop instead of
        // spinning; this guarantees termination even when a gap can't be
        // filled.
        if (required.length <= beforeCount) {
          break;
        }
      }

      const candles = [...toSave, ...local.bars].sort(
        (a, b) => a.time - b.time
      );
      // Preserve the existing firstTime from cache if available.
      // Only set firstTime when we actually tried to fetch from a specific
      // start point AND the API confirmed there's no earlier data.
      // IMPORTANT: Do NOT set firstTime from TradingView's initial countBack-limited
      // request — a response starting at March 25 with countBack=300 does NOT mean
      // the exchange has no data before March 25, it just means we only asked for 300 bars.
      // firstTime should only be set by backtesting requests that fetch exhaustively.
      // The read covered [from, to] only, so bars cached before `from` are
      // known from the series' earliest cached time instead.
      let firstTime: number | undefined = local.firstTime;
      if (
        !anyFailed &&
        candles.length &&
        candles[0].time > from &&
        (local.minTime === undefined || local.minTime >= from) &&
        !period.firstDataRequest &&
        period.countBack === Infinity
      ) {
        // This is an exhaustive fetch (backtesting), not a countBack-limited TV request.
        // Safe to conclude the exchange has no data before candles[0].time.
        const candidateFirstTime = candles[0].time;
        if (!firstTime || candidateFirstTime < firstTime) {
          firstTime = candidateFirstTime;
        }
      }
      // An empty answer from the start of the window means the venue's
      // history begins at the first bar there is — unless bars cached before
      // `from` show that empty range is a gap, not the beginning.
      const historyStart =
        emptyFromStart &&
        candles.length &&
        (local.minTime === undefined || local.minTime >= from)
          ? candles[0].time
          : undefined;
      // A read that timed out tells us nothing about what is stored, so do
      // not pile a write onto a store that is not answering.
      if (!local.readTimedOut) {
        await this.saveLocal(
          this.seriesInfo(symbol, interval, baseAsset, quoteAsset),
          toSave.sort((a, b) => a.time - b.time),
          {
            firstTime: firstTime !== local.firstTime ? firstTime : undefined,
            historyStart:
              historyStart !== undefined &&
              (local.historyStart === undefined ||
                historyStart < local.historyStart)
                ? historyStart
                : undefined,
            keep: { from, to },
          }
        );
      }
      const map: Map<number, Bar> = new Map();
      for (const r of required) {
        map.set(r.time, r);
      }
      required = Array.from(map.values());
      return required
        .sort((a, b) => a.time - b.time)
        .filter((c) => c.time >= from && c.time <= to);
    } catch (e) {
      this.handleError(`Catch in get candles ${(e as Error)?.message}`);
      return [];
    }
  }

  private async getCandlesFromExchange({
    symbol,
    period: { from, to },
    interval,
    updateProgress,
    index,
    total,
    handleErrorByCandles,
    signal,
  }: Omit<GetCandlesInput, 'baseAsset' | 'quoteAsset'>): Promise<ExchangeFetch> {
    try {
      // Per-venue candle page size. This is BOTH the `limit` we send and the
      // width of each request window, and the iteration budget below is
      // `ceil(range / step / requestStep)` — decided BEFORE any request goes
      // out. So a value larger than what the venue actually serves is a
      // CORRECTNESS bug, not just a slow one: every page comes back short,
      // the budget runs out before the cursor reaches the end, and the loader
      // stops with no error. The backtest then silently runs on a shorter
      // period than the one the user asked for.
      // Values below were measured through our own `/candles` (direct
      // exchange-connector path, i.e. what a self-hosted install and prod's
      // archive-miss fallback receive) at 15m/1h/1d — a page size must hold at
      // EVERY interval, since this constant is interval-independent.
      // Deliberately NOT raised: `bitget` spot. It serves 1000/page only while
      // the window stays inside its recent-candles lookback (83 days at 1h);
      // a 1000-bar window at 1d/1w falls through to the history endpoint,
      // which is hard-capped at 200. Measured on a 730-day 1d range: 200 gives
      // 731 bars, 1000 gives 200. The conservative 200 is the correct value.
      const requestStep =
        this.exchangeName === ExchangeEnum.binance ||
        this.exchangeName === ExchangeEnum.binanceUS ||
        this.exchangeName === ExchangeEnum.mexc
          ? 1000
          : this.exchangeName === ExchangeEnum.bybit ||
              this.exchangeName === ExchangeEnum.bybitCoinm ||
              this.exchangeName === ExchangeEnum.bybitUsdm
            ? 999
            : this.exchangeName === ExchangeEnum.binanceUsdm ||
                this.exchangeName === ExchangeEnum.binanceCoinm ||
                this.exchangeName === ExchangeEnum.kucoin
              ? 1500
              : this.exchangeName === ExchangeEnum.okx ||
                  this.exchangeName === ExchangeEnum.okxInverse ||
                  this.exchangeName === ExchangeEnum.okxLinear
                ? 100
                : this.exchangeName === ExchangeEnum.coinbase
                  ? 300
                  : this.exchangeName === ExchangeEnum.kraken ||
                      this.exchangeName === ExchangeEnum.krakenSpot ||
                      this.exchangeName === ExchangeEnum.krakenAll
                    ? 720
                    : // Kraken FUTURES is a different endpoint from Kraken
                      // spot's 720-capped OHLC: it serves up to 7000 bars in
                      // one call. 5000 leaves headroom under that ceiling.
                      this.exchangeName === ExchangeEnum.krakenUsdm ||
                        this.exchangeName === ExchangeEnum.hyperliquid ||
                        this.exchangeName === ExchangeEnum.hyperliquidLinear
                      ? 5000
                      : this.exchangeName === ExchangeEnum.bitgetUsdm ||
                          this.exchangeName === ExchangeEnum.bitgetCoinm
                        ? 2000
                        : // Aster klines serve at most 1500 bars a call.
                          this.exchangeName === ExchangeEnum.aster ||
                            this.exchangeName === ExchangeEnum.paperAster ||
                            this.exchangeName === ExchangeEnum.asterUsdm ||
                            this.exchangeName === ExchangeEnum.paperAsterUsdm
                          ? 1500
                          : 200;
      const step = timeIntervalMap[interval];
      const count = Math.max(Math.ceil((to - from) / step / requestStep), 0);
      logger.info(
        `[Candles.getCandlesFromExchange] Starting: symbol=${symbol} interval=${interval} from=${new Date(from).toISOString()} to=${new Date(to).toISOString()} expectedIterations=${count} requestStep=${requestStep}`
      );

      const data: Bar[] = [];
      const dataIndex: Set<number> = new Set();
      let prev = from - step;
      let ind = 0;
      const maxIterations = count * 2; // Safety limit to prevent infinite loops
      let actualIterations = 0;
      const maxAttempts = 3;
      const retryDelayMs = 1_000;
      // Leading chunks the venue answered with nothing — see the empty-chunk
      // branch below. Counted so the completion log states the range actually
      // covered instead of implying the requested one was served.
      let leadingEmptyChunks = 0;
      // Any failed request or early stop: the range was not fully asked for.
      let failed = false;

      for (const request of [...Array(count).keys()]) {
        if (this._stop) {
          return { bars: [], emptyHead: false, failed: true };
        }
        // Selection changed mid-load — stop and hand back what we have.
        if (signal?.aborted) {
          return {
            bars: data,
            emptyHead: leadingEmptyChunks > 0,
            failed: true,
          };
        }

        actualIterations++;
        if (actualIterations > maxIterations) {
          console.error(
            `[Candles.getCandlesFromExchange] SAFETY BREAK: Exceeded ${maxIterations} iterations (expected ${count}) | symbol=${symbol} | Collected ${data.length} bars so far`
          );
          failed = true;
          break;
        }

        ind++;
        // Each page after the first starts AT the last bar already held (one
        // bar of overlap). When the venue answers with that bar first it
        // served the head of the window, so a gap to its next bar is a real
        // closure (a tokenized stock's night/weekend) and the in-page fill
        // below bridges it. Starting one bar later left every such closure on
        // a page boundary, unbridged, and the gap refill then walked each
        // pair a second time — one request per closure, while the progress
        // bar already read that pair as done (100% on the last pair). A page
        // whose head was dropped (cold venue cache) does not start with that
        // bar, so its gap stays for the refill as before.
        const lastHeld = data.length ? prev - step : undefined;
        const fromThis = (lastHeld ?? prev) / 1000;
        const toThis =
          Math.min(from + (request + 1) * step * requestStep, to) / 1000;

        logger.info(
          `[Candles.getCandlesFromExchange] Iteration ${ind}/${count}: fromThis=${new Date(fromThis * 1000).toISOString()} toThis=${new Date(toThis * 1000).toISOString()} prevMs=${prev} collectedSoFar=${data.length}`
        );
        if (updateProgress) {
          const add = (index ?? 0) / (total ?? 1);
          const mult = 1 / (total ?? 1);
          updateProgress(
            (ind / count) * mult + add,
            `Loading ${symbol}@${intervalMap[interval]} period from ${new Date(
              fromThis * 1000
            ).toUTCString()} to ${new Date(toThis * 1000).toUTCString()}`
          );
        }
        // IMPORTANT: historyApi expects startAt/endAt in milliseconds.
        // Previously we sent seconds, which caused API to ignore the range and return most recent candles.
        // A failed request resolves to [], the same as an empty range, and an
        // empty page after data reads as the end of history below — so one
        // failed page used to end the load early and the backtest ran on a
        // shorter period. Retry the same window; if it keeps failing, say so.
        let candles: Bar[] | null = null;
        let lastError = '';
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const outcome = { failed: false, error: undefined as unknown };
          const result = await requestCandles({
            symbol,
            endAt: `${toThis * 1000}`,
            startAt: `${fromThis * 1000}`,
            type: interval, // Use raw interval value (e.g., '1h') instead of display string (e.g., '1 hour')
            exchange: this.exchangeName,
            limit: requestStep,
            ...(signal ? { signal } : {}),
            onError: (error) => {
              outcome.failed = true;
              outcome.error = error;
            },
          });
          if (this._stop || signal?.aborted) {
            return {
              bars: data,
              emptyHead: leadingEmptyChunks > 0,
              failed: true,
            };
          }
          if (!outcome.failed) {
            // Convert CandleResponse[] to Bar[]
            candles = result.map((c) => ({
              open: +c.open,
              high: +c.high,
              low: +c.low,
              close: +c.close,
              volume: +c.volume,
              time: c.time,
            }));
            break;
          }
          failed = true;
          lastError =
            outcome.error instanceof Error
              ? outcome.error.message
              : String(outcome.error);
          console.error(
            `[Candles.getCandlesFromExchange] API error at iteration ${ind}/${count} (attempt ${attempt}/${maxAttempts}): ${lastError}`
          );
          if (attempt < maxAttempts) {
            await new Promise((resolve) =>
              setTimeout(resolve, retryDelayMs * attempt)
            );
          }
        }
        if (!candles) {
          const failureMsg = `Failed to fetch ${symbol} candles after ${maxAttempts} attempts. Last error: ${lastError}`;
          console.error(
            `[Candles.getCandlesFromExchange] STOPPING: ${failureMsg}`
          );
          if (handleErrorByCandles) {
            handleErrorByCandles(failureMsg);
          }
          return {
            bars: data,
            emptyHead: leadingEmptyChunks > 0,
            failed: true,
          };
        }

        logger.info(
          `[Candles.getCandlesFromExchange] Iteration ${ind}/${count}: Received ${candles.length} candles | First: ${candles.length > 0 ? new Date(candles[0].time).toISOString() : 'N/A'} | Last: ${candles.length > 0 ? new Date(candles[candles.length - 1].time).toISOString() : 'N/A'}`
        );

        // Only the overlap bar came back: nothing new, as an empty page was.
        if (
          lastHeld !== undefined &&
          candles.every((c) => c.time <= lastHeld)
        ) {
          candles = [];
        }

        // An empty chunk means one of two very different things, and they must
        // not be treated alike.
        if (candles.length === 0) {
          if (data.length > 0) {
            // We already have bars and the exchange stopped serving: this is
            // the END of available history. Stop (also prevents an infinite
            // loop, since `prev` only advances off the last received candle).
            console.warn(
              `[Candles.getCandlesFromExchange] No candles returned at iteration ${ind}/${count} - stopping loop | Collected ${data.length} bars total`
            );
            break;
          }
          // Nothing collected yet: the requested window BEGINS BEFORE the
          // earliest candle this venue will serve for this pair. Two very
          // different causes produce this identical signal, and the loader
          // cannot tell them apart from a single empty chunk:
          //   • the market did not exist yet (newly listed pair / young
          //     contract), or
          //   • the VENUE caps how far back its candle endpoint reaches —
          //     Kraken's spot `OHLC` returns only its most recent 720 candles
          //     per interval and ignores an earlier `since` entirely, so 1h
          //     history stops 30 days back no matter what is requested
          //     (community #4970).
          // Either way the right move is the same: skip the gap rather than
          // break (breaking aborted the whole load and rendered "No data here"
          // even though recent candles exist). `prev` is advanced past the
          // probed chunk so the loop still makes real progress, bounded by the
          // existing count / maxIterations guards. What must NOT happen is
          // asserting the pre-listing reading — the run is then quietly
          // shortened, which is why the backtest results header compares the
          // requested window against the covered one and says so.
          leadingEmptyChunks++;
          logger.info(
            `[Candles.getCandlesFromExchange] Empty leading chunk at iteration ${ind}/${count} - no candles before ${new Date(toThis * 1000).toISOString()} (pair not listed yet, or venue history limit); skipping ahead`
          );
          prev = toThis * 1000;
          continue;
        }

        // CRITICAL FIX: Update prev based on ACTUAL last candle received, not requested range
        // This ensures we make real progress and don't re-request the same data
        const lastCandleTime = candles[candles.length - 1].time;
        const oldPrev = prev;
        prev = lastCandleTime + step; // Start next request AFTER the last candle we got

        logger.info(
          `[Candles.getCandlesFromExchange] Iteration ${ind}/${count}: Updated prev from ${new Date(oldPrev).toISOString()} to ${new Date(prev).toISOString()} | Advancement: ${((prev - oldPrev) / 1000 / 60).toFixed(0)}min`
        );

        // Check if we're stuck (prev not advancing)
        if (prev <= oldPrev && data.length) {
          console.error(
            `[Candles.getCandlesFromExchange] STUCK: prev not advancing! iteration=${ind} oldPrev=${new Date(oldPrev).toISOString()} newPrev=${new Date(prev).toISOString()} - BREAKING to prevent infinite loop`
          );
          failed = true;
          break;
        }

        // Check if we've reached the target end time
        if (lastCandleTime >= to) {
          logger.info(
            `[Candles.getCandlesFromExchange] Reached target end time at iteration ${ind}/${count} | lastCandle=${new Date(lastCandleTime).toISOString()} target=${new Date(to).toISOString()} | Collected ${data.length} bars`
          );
          // Continue processing this batch but may stop after
        }

        let i = 0;
        for (const d of candles) {
          const obj = [d];
          if (i !== 0) {
            const prevCandle = candles[i - 1];
            if (d.time - prevCandle.time > step) {
              const missed = Math.ceil((d.time - prevCandle.time) / step);
              for (const m of [...Array(missed).keys()]) {
                const time = prevCandle.time + step * (m + 1);
                if (!obj.find((o) => o.time === time)) {
                  obj.push({
                    open: prevCandle.close,
                    high: prevCandle.close,
                    low: prevCandle.close,
                    close: prevCandle.close,
                    volume: 0,
                    time,
                  });
                }
              }
            }
          }
          for (const o of obj) {
            if (!dataIndex.has(o.time)) {
              data.push({
                open: +o.open,
                high: +o.high,
                low: +o.low,
                close: +o.close,
                volume: +o.volume,
                time: o.time,
              });
              dataIndex.add(o.time);
            }
          }
          i++;
        }

        // After processing candles, check if we should continue
        if (prev >= to) {
          logger.info(
            `[Candles.getCandlesFromExchange] Stopping: prev (${new Date(prev).toISOString()}) reached target (${new Date(to).toISOString()}) at iteration ${ind}/${count} | Total bars: ${data.length}`
          );
          break;
        }
      }

      logger.info(
        `[Candles.getCandlesFromExchange] Completed: symbol=${symbol} interval=${interval} iterations=${ind}/${count} actualIterations=${actualIterations} totalBars=${data.length} uniqueBars=${dataIndex.size}`
      );
      if (leadingEmptyChunks > 0 && data.length > 0) {
        // Say plainly that the caller is getting less than it asked for. The
        // user-facing counterpart is the backtest results header, which flags
        // the same shortfall; this line is what makes it diagnosable from a
        // console log alone.
        logger.warn(
          `[Candles.getCandlesFromExchange] Requested from ${new Date(from).toISOString()} but ${this.exchangeName} served nothing before ${new Date(data[0].time).toISOString()} for ${symbol}@${interval} (${leadingEmptyChunks} empty leading chunk(s)) - the pair listed later, or this venue caps its candle history`
        );
      }
      return { bars: data, emptyHead: leadingEmptyChunks > 0, failed };
    } catch (e) {
      if (handleErrorByCandles) {
        handleErrorByCandles((e as Error)?.message || (e as string));
      }
      return { bars: [], emptyHead: false, failed: true };
    }
  }
}

export default Candles;
