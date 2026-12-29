import { useExchangesStore } from '@/stores/exchangesStore';
import { useUsdRateStore } from '@/stores/usdRateStore';
import {
  GraphQLClient,
  DEFAULT_READ_TIMEOUT_MS,
} from '../lib/api/GraphQLClient';
import { fetchWithTimeout } from '../lib/fetchWithTimeout';
import { otherQueries } from '../lib/api/GraphQLQueries-other-queries';
import { logger } from '../lib/loggerInstance';
import { getCachedPrices, saveCachedPrices } from '../lib/priceCache';
import { waitForUsdRateStoreHydration } from '../lib/storeUtils';
import {
  ExchangeEnum,
  StatusEnum,
  type GetLatestPricesResult,
  type Prices,
} from '../types';

// Generate random ID utility function
function generateId(length: number): string {
  let result = '';
  const characters =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const charactersLength = characters.length;
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }
  return result;
}

// Get exchanges that have active trades (this will be populated dynamically)
let activeExchanges: Set<ExchangeEnum> = new Set();

// Function to set active exchanges based on current trades
export const setActiveExchanges = (exchanges: string[]) => {
  activeExchanges = new Set(exchanges.map((ex) => ex as ExchangeEnum));
  logger.debug('[Price] Active exchanges set:', Array.from(activeExchanges));
};

// Get exchanges to fetch prices from (only active exchanges + essential ones)
const getExchangesToFetch = (_loadUs: boolean) => {
  const essential = [
    ExchangeEnum.binance,
    ExchangeEnum.binanceCoinm,
    ExchangeEnum.binanceUsdm,
    ExchangeEnum.kucoin,
    ExchangeEnum.kucoinInverse,
    ExchangeEnum.kucoinLinear,
    ExchangeEnum.bybit,
    ExchangeEnum.bybitUsdm,
    ExchangeEnum.bybitCoinm,
    ExchangeEnum.okx,
    ExchangeEnum.okxInverse,
    ExchangeEnum.okxLinear,
    ExchangeEnum.bitget,
    ExchangeEnum.bitgetUsdm,
    ExchangeEnum.bitgetCoinm,
    ExchangeEnum.coinbase,
    ExchangeEnum.hyperliquid,
    ExchangeEnum.hyperliquidLinear,
    // Kraken (incl. tokenized-stock "xStocks") was missing here, and the
    // dynamic activeExchanges effect (useDcaDeals) is commented out — so the
    // dashboard never fetched Kraken prices, leaving every Kraken deal's
    // unrealized P&L stuck on "Price unavailable".
    ExchangeEnum.kraken,
    ExchangeEnum.krakenUsdm,
    ExchangeEnum.aster,
    ExchangeEnum.asterUsdm,
    // Binance US used to be reachable only through the `loadUs` flag. V1
    // derived that flag from the user's connected exchanges (`botTablePage.tsx`
    // / `useDCAPage.ts`: `!!userExchanges.find(ue => ue.provider === binanceUS)`),
    // but every V2 call site passes a hardcoded `false` — so binanceUS tickers
    // were never fetched at all. That left every binanceUS bot with an empty
    // `findRates`, collapsing its Value/uPnL to $0.00 and pinning
    // `loadedPrices: false` (the permanently dimmed "Updating value with
    // latest prices…" state). Treat it as essential like every other venue.
    ExchangeEnum.binanceUS,
  ];

  // Combine essential exchanges with active exchanges
  const exchangesToFetch = new Set([
    ...essential,
    ...Array.from(activeExchanges),
  ]);

  // `loadUs` is kept for call-site compatibility; binanceUS is now always
  // fetched (see above), so it no longer gates anything.
  const filtered = Array.from(exchangesToFetch);

  logger.debug('[Price] Exchanges to fetch:', filtered);
  return filtered;
};

let pricesStorage: Prices = [];
let lastUpdate = 0;
let usdRate = 1;
let usdRateRequested = false;
const interval = 60 * 1000; // 60 seconds

type CBType = {
  fn: (data: GetLatestPricesResult) => void;
  id: string;
  once?: boolean;
};

let cbs: CBType[] = [];

const handleResult = (data: GetLatestPricesResult) => {
  for (const cb of cbs) {
    cb.fn(data);
  }
  cbs = cbs.filter((cb) => !cb.once);
};

const requestPrices = async (exchange: ExchangeEnum) => {
  const baseUrl = import.meta.env.VITE_API_ENDPOINT || 'http://localhost:4000';
  // Use REST API endpoint as described in the guide
  const url = `${baseUrl}/tickers?exchange=${exchange}`;

  try {
    logger.debug(`[Price] Fetching prices for ${exchange} from:`, url);
    logger.debug(`[Price] API endpoint:`, import.meta.env.VITE_API_ENDPOINT);

    // No custom headers: a plain GET is a CORS "simple request", so the
    // browser skips the OPTIONS preflight it would otherwise send per poll.
    const response = await fetchWithTimeout(url, { method: 'GET' });

    const responseData = await response.json();
    logger.debug(`[Price] API response for ${exchange}:`, {
      status: response.status,
      statusText: response.statusText,
      data: responseData,
      url: url,
    });

    if (response.ok) {
      // Handle the response structure from REST API
      // Expected format: { status: "OK", data: Array<{ pair: string, price: number }> }
      if (responseData.status === 'OK' && Array.isArray(responseData.data)) {
        return {
          status: StatusEnum.ok,
          data: responseData.data,
          reason: null,
        };
      }

      // Handle direct array response (fallback)
      if (Array.isArray(responseData)) {
        return {
          status: StatusEnum.ok,
          data: responseData,
          reason: null,
        };
      }

      // Handle error response
      if (responseData.status === 'NOTOK') {
        return {
          status: StatusEnum.notok,
          data: null,
          reason: responseData.reason || 'Unknown error',
        };
      }
    }

    throw new Error(`HTTP error! status: ${response.status}`);
  } catch (error) {
    logger.error(`[Price] Error fetching prices for ${exchange}:`, error);
    return {
      status: StatusEnum.notok,
      data: null,
      reason: error instanceof Error ? error.message : 'Unknown error',
    };
  }
};

// Last good ticker snapshot per exchange (paper mirrors included), so an
// exchange that is not refetched this cycle, or whose request failed, keeps
// its previous prices instead of disappearing from the list.
const pricesByExchange = new Map<ExchangeEnum, Prices>();
const exchangeFetchedAt = new Map<ExchangeEnum, number>();
// Exchanges the account has no connection to are refreshed this often.
const otherExchangesInterval = 5 * 60 * 1000;

/** `paperBybit` -> `bybit`; real exchanges pass through. */
const toRealExchange = (exchange: string) =>
  exchange.startsWith('paper')
    ? `${exchange.charAt(5).toLowerCase()}${exchange.slice(6)}`
    : exchange;

/** Real exchanges behind the account's connections (paper ones mapped back). */
const getConnectedExchanges = (): Set<ExchangeEnum> => {
  const result = new Set<ExchangeEnum>();
  try {
    for (const ex of useExchangesStore.getState().getAllExchanges()) {
      const provider = `${ex.provider ?? ''}`;
      if (!provider) continue;
      const real = toRealExchange(provider);
      result.add(real as ExchangeEnum);
      // okxInverse tickers also fill okxLinear (see toPriceEntries).
      if (real === ExchangeEnum.okxLinear) result.add(ExchangeEnum.okxInverse);
    }
  } catch (error) {
    logger.warn('[Price] Could not read connected exchanges:', error);
  }
  return result;
};

const toPriceEntries = (
  exchange: ExchangeEnum,
  rows: { pair: string; price: number | string }[]
): Prices => {
  const entries: Prices = [];
  for (const d of rows) {
    // Handle the AllPricesResponse structure: { pair: string, price: number }
    const data = {
      symbol: d.pair,
      price: typeof d.price === 'number' ? d.price : parseFloat(d.price),
    };
    if (!data.price || isNaN(data.price)) continue;
    entries.push({ ...data, exchange });

    // Add paper exchange version
    if (exchange !== ExchangeEnum.binanceUS) {
      entries.push({
        ...data,
        exchange: `paper${exchange
          .at(0)
          ?.toUpperCase()}${exchange.slice(1, exchange.length)}` as ExchangeEnum,
      });
    }

    // Special handling for OKX inverse
    if (exchange === ExchangeEnum.okxInverse) {
      entries.push({ ...data, exchange: ExchangeEnum.okxLinear });
      entries.push({ ...data, exchange: ExchangeEnum.paperOkxLinear });
    }
  }
  return entries;
};

const fetchExchanges = (exchanges: ExchangeEnum[]) =>
  Promise.all(
    exchanges.map((exchange) =>
      requestPrices(exchange)
        .then((res) => {
          if (res.status === StatusEnum.ok && res.data) {
            pricesByExchange.set(exchange, toPriceEntries(exchange, res.data));
            exchangeFetchedAt.set(exchange, new Date().getTime());
          } else if (import.meta.env.DEV) {
            logger.warn(
              `[Price] Failed to fetch prices from ${exchange}:`,
              res.reason
            );
          }
        })
        .catch((error) => {
          if (import.meta.env.DEV) {
            logger.error(
              `[Price] Error fetching prices from ${exchange}:`,
              error
            );
          }
        })
    )
  );

let inWork = false;

export async function getPrices(
  loadUs: boolean,
  returnPrice: false
): Promise<void>;
export async function getPrices(
  loadUs: boolean,
  returnPrice: true
): Promise<Prices>;
export async function getPrices(
  loadUs: boolean,
  returnPrice: boolean
): Promise<Prices | void> {
  if (import.meta.env.DEV) {
    logger.debug('[Price] getPrices called', {
      loadUs,
      returnPrice,
      pricesStorageLength: pricesStorage.length,
      lastUpdate,
      timeSinceLastUpdate: new Date().getTime() - lastUpdate,
      interval,
      inWork,
    });
  }

  if (
    pricesStorage.length > 0 &&
    new Date().getTime() - lastUpdate < interval
  ) {
    if (import.meta.env.DEV) {
      logger.debug('[Price] Using existing cache');
    }
    return returnPrice ? pricesStorage : undefined;
  }
  if (inWork) {
    if (import.meta.env.DEV) {
      logger.debug('[Price] Already in work, returning existing cache');
    }
    return returnPrice ? pricesStorage : undefined;
  }
  inWork = true;
  try {
    if (import.meta.env.DEV) {
      logger.debug('[Price] Starting price fetch process');
    }
    const latestPricesUpdate: Prices = [];
    if (!usdRateRequested) {
      try {
        // Wait for USD rate store to hydrate from IndexedDB before accessing
        const storeRate = await waitForUsdRateStoreHydration(useUsdRateStore);

        if (storeRate && storeRate > 0) {
          usdRate = storeRate;
          usdRateRequested = true;
          if (import.meta.env.DEV) {
            logger.debug(
              '[Price] USD rate loaded from hydrated store:',
              usdRate
            );
          }
        }
      } catch (error) {
        logger.warn(
          '[Price] Failed to wait for USD rate store hydration:',
          error
        );
      }
    }
    // Get USD rate if not already requested
    if (!usdRateRequested) {
      try {
        const graphQLClient = new GraphQLClient(
          import.meta.env.VITE_API_ENDPOINT || 'http://localhost:4000'
        );
        const usdRateRequest = await graphQLClient.request<{
          getUsdRate: {
            status: string;
            reason: string | null;
            data: number;
          };
        }>(otherQueries.getUsdRate().query, undefined, {
          timeoutMs: DEFAULT_READ_TIMEOUT_MS,
        });

        if (usdRateRequest.getUsdRate.status === 'OK') {
          usdRateRequested = true;
          usdRate = usdRateRequest.getUsdRate.data;
          useUsdRateStore.getState().setRate(usdRate);
          if (import.meta.env.DEV) {
            logger.debug('[Price] USD rate fetched:', usdRate);
          }
        }
      } catch (error) {
        logger.warn('[Price] Failed to fetch USD rate:', error);
        // Use default rate of 1 for USD
        usdRate = 1;
      }
    }

    const usdEntry = {
      symbol: 'USDTZUSD',
      price: usdRate,
      exchange: 'all',
    } as Prices[number];

    // Connected exchanges first and every cycle; the rest (still needed by
    // pages that show other venues) on a slower cadence and after the
    // connected ones have been published, so a dashboard is not held back by
    // tickers for exchanges the account does not use.
    const exchangesToFetch = getExchangesToFetch(loadUs);
    const connected = getConnectedExchanges();
    const now = new Date().getTime();
    const firstWave = connected.size
      ? exchangesToFetch.filter((e) => connected.has(e))
      : exchangesToFetch;
    const secondWave = connected.size
      ? exchangesToFetch.filter(
          (e) =>
            !connected.has(e) &&
            now - (exchangeFetchedAt.get(e) ?? 0) >= otherExchangesInterval
        )
      : [];

    if (import.meta.env.DEV) {
      logger.debug('[Price] Fetching prices from exchanges:', {
        firstWave,
        secondWave,
      });
    }

    const publish = () => {
      latestPricesUpdate.length = 0;
      latestPricesUpdate.push(usdEntry);
      for (const entries of pricesByExchange.values()) {
        latestPricesUpdate.push(...entries);
      }
      pricesStorage = [...latestPricesUpdate];
      lastUpdate = new Date().getTime();

      const result: GetLatestPricesResult = {
        status: StatusEnum.ok,
        data: pricesStorage,
        reason: null,
      };

      // Save to cache for next page load
      saveCachedPrices(result).catch((error) => {
        logger.warn('[Price] Failed to save prices to cache:', error);
      });

      if (!returnPrice) handleResult(result);
    };

    await fetchExchanges(firstWave);
    if (secondWave.length) {
      // Publish what the account trades on before waiting on the rest.
      publish();
      await fetchExchanges(secondWave);
    }
    publish();
    inWork = false;

    if (import.meta.env.DEV) {
      logger.debug('[Price] Total prices fetched:', pricesStorage.length);
    }

    return returnPrice ? pricesStorage : undefined;
  } catch (error) {
    inWork = false;
    logger.error('Error fetching prices:', error);

    // Send error result to callbacks
    handleResult({
      status: StatusEnum.notok,
      data: null,
      reason: error instanceof Error ? error.message : 'Unknown error',
    });

    return returnPrice ? pricesStorage : undefined;
  }
}

let timer: NodeJS.Timeout | null = null;

// A sleeping or frozen tab runs no timer, so refresh as soon as it is back.
const refreshWhenVisible = () => {
  if (document.visibilityState === 'visible') void getPrices(false, false);
};

const setTimer = (loadUs: boolean) => {
  timer = setInterval(() => getPrices(loadUs, false), interval);
  document.addEventListener('visibilitychange', refreshWhenVisible);
};

const unsubscribePrices = (idCB: string) => {
  cbs = cbs.filter((cb) => cb.id !== idCB);
  if (cbs.length === 0) {
    if (timer) {
      clearInterval(timer);
      timer = null;
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    }
  }
};

let persistedPricesPromise: Promise<Prices | null> | null = null;

/**
 * Read the IndexedDB price snapshot at most once per session. The snapshot
 * seeds `pricesStorage` (with `lastUpdate` left at 0 so the next `getPrices`
 * still refreshes from the network) unless a fetch already landed.
 */
const readPersistedPricesOnce = (): Promise<Prices | null> => {
  if (!persistedPricesPromise) {
    persistedPricesPromise = getCachedPrices()
      .then((cached) => {
        if (cached && cached.status === StatusEnum.ok && cached.data) {
          if (pricesStorage.length === 0) pricesStorage = cached.data;
          return cached.data;
        }
        return null;
      })
      .catch((error) => {
        logger.warn('[Price] Failed to load cached prices:', error);
        return null;
      });
  }
  return persistedPricesPromise;
};

/**
 * Get latest prices
 *
 * First returns cached prices immediately if available (even from previous session),
 * then fetches updated prices in background and publishes to listeners.
 *
 * @param {(data: GetLatestPricesResult) => void} cb Callback to process result
 * @param {boolean} loadUs Whether to load Binance US exchange
 */
const getLatestPrices = (
  cb: (data: GetLatestPricesResult) => void,
  loadUs: boolean
) => {
  const idCB = generateId(20);

  const hasFreshMemory = () =>
    pricesStorage.length > 0 && new Date().getTime() - lastUpdate < interval;

  if (hasFreshMemory()) {
    // Fresh in-memory prices: hand them over and skip IndexedDB entirely.
    if (import.meta.env.DEV) {
      logger.debug('[Price] Using fresh in-memory prices');
    }
    cb({
      status: StatusEnum.ok,
      data: pricesStorage,
      reason: null,
    });
  } else if (pricesStorage.length > 0) {
    // Stale in-memory prices (a previous session's cache or an old fetch):
    // still better than nothing while the refresh is in flight.
    cb({ status: StatusEnum.ok, data: pricesStorage, reason: null });
  } else {
    // Nothing in memory yet: read the persisted snapshot ONCE per session and
    // deliver it only if no network fetch has landed in the meantime. The old
    // code read IndexedDB for every subscriber and delivered whatever it found
    // whenever the read resolved — after the fresh prices when a network fetch
    // won the race, so every subscriber was left on the older snapshot until
    // the next 60 s tick.
    void readPersistedPricesOnce().then((cached) => {
      if (!cached || lastUpdate !== 0) return;
      if (!cbs.some((c) => c.id === idCB)) return; // unsubscribed meanwhile
      cb({ status: StatusEnum.ok, data: cached, reason: null });
    });
  }

  // Register callback for background updates
  cbs.push({
    fn: cb,
    id: idCB,
    once: false,
  });

  // Start fetching if not already in progress
  if (!timer) {
    if (import.meta.env.DEV) {
      logger.debug('[Price] Starting price fetching timer');
    }
    getPrices(loadUs, false);
    setTimer(loadUs);
  }

  return () => unsubscribePrices(idCB);
};

/**
 * Get specific price
 */
export const getSymbolPrice = async (
  symbol: string,
  exchange: ExchangeEnum
) => {
  if (pricesStorage.length > 0) {
    return pricesStorage.find(
      (p) => p.symbol === symbol && p.exchange === exchange
    );
  }
  const prices = await getPrices(exchange === ExchangeEnum.binanceUS, true);
  return prices?.find((p) => p.symbol === symbol);
};

/**
 * Get locally cached prices (synchronous)
 */
export const getLocalPrices = () => pricesStorage;

/**
 * When prices were last fetched from the network; 0 while only the persisted
 * (previous-session) snapshot is loaded.
 */
export const getPricesFetchedAt = () => lastUpdate;

// Two missed cycles of the slowest refresh.
const maxPriceAge = 2 * otherExchangesInterval;

/** Whether this exchange's prices were fetched recently enough to be live. */
export const areExchangePricesFresh = (exchange: string) => {
  const real = toRealExchange(exchange) as ExchangeEnum;
  const fetchedAt = Math.max(
    exchangeFetchedAt.get(real) ?? 0,
    // okxInverse tickers also fill okxLinear (see toPriceEntries).
    real === ExchangeEnum.okxLinear
      ? (exchangeFetchedAt.get(ExchangeEnum.okxInverse) ?? 0)
      : 0
  );
  return new Date().getTime() - fetchedAt < maxPriceAge;
};

export default getLatestPrices;
