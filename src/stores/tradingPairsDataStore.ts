import type { AssetClass } from '@/hooks/useTradingPairs';
import logger from '@/lib/loggerInstance';
import { createIndexedDBStorage } from '@/lib/zustand-indexeddb-storage';
import type { ExchangeEnum } from '@/types';
import type { OKXSource } from '@/types/exchange.types';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface TradingPair {
  pair: string;
  exchange: ExchangeEnum;
  baseAsset: {
    name: string;
    minAmount: number;
    maxAmount: number;
    step: number;
  };
  quoteAsset: {
    name: string;
    minAmount: number;
  };
  priceAssetPrecision: number;
  crossAvailable: boolean;
  // Normalized asset class from the backend (default 'crypto'). Preserved
  // through the store so consumers (pair-picker, icons) can read it.
  assetCategory?: AssetClass;
  // Canonical/curated-listing flag (HL spot only; absent elsewhere => canonical).
  // Preserved through the store for the pair-picker "Canonical only" toggle.
  isCanonical?: boolean;
  // Clean ticker of the stock a tokenized-stock market tracks (`AAPL` for
  // Bitget's `rAAPL`), set by the backend from the exchange's own flag or a
  // hand-checked map. Absent => the base name is the ticker.
  underlying?: string;
  minLeverage?: number;
  maxLeverage?: number;
  // Delivery time (ms epoch) of a dated futures contract, from the exchange's
  // instrument info. Absent for perpetuals and spot.
  deliveryTime?: number;
  // OKX account-origin owning this pair. `my` = OKX Europe (eea.okx.com) USDC/EUR
  // spot universe; unset for the global feed + all other exchanges. The bot form
  // serves an account its pairs by matching this to the account's okxSource.
  source?: OKXSource;
}

export interface TradingPairsByExchange {
  [exchangeName: string]: TradingPair[];
}

export interface TradingPairsDataState {
  // Nested structure: {[provider]: {[pair]: TradingPair}}
  pairsByProvider: Record<string, Record<string, TradingPair>>;
  timestamp: number;
  /** Trading context (live/paper/demo) the saved pairs were fetched for. */
  context: string | null;
  isLoading: boolean;
  error: string | null;
  /** Whether pairs have been loaded at least once this session / since last stale-mark. */
  initialLoaded: boolean;
  /** True once IndexedDB rehydration has completed (or failed). Consumers should
   *  treat this as loading — without it the initial in-memory state (empty
   *  pairsByProvider, isLoading=false) is indistinguishable from "fetched and
   *  there really are no pairs". */
  _hasHydrated: boolean;

  // Actions
  setPairs: (pairs: TradingPair[], context?: string) => void;
  getPairsByExchange: (exchange?: ExchangeEnum) => TradingPair[];
  getAllPairs: () => TradingPair[];
  getPairsByExchangeFlat: () => TradingPairsByExchange; // For backward compatibility
  isExpired: () => boolean;
  clearExpiredPairs: () => void;
  /** Mark data as stale (e.g. on trading-context switch) while keeping
   *  existing pairs in memory so the UI doesn't flash empty. */
  markStale: () => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setHasHydrated: (state: boolean) => void;
  clearAll: () => void;
  hasData: () => boolean;
}

// A saved pair list is refreshed 45–75 min (60 on average) after it was
// loaded. The point inside that window is drawn once per tab, so tabs do not
// refresh in step: a refresh aligned to the wall clock made every open tab
// request the full pair list in the same second.
export const PAIRS_REFRESH_MIN_MS = 45 * 60 * 1000;
export const PAIRS_REFRESH_JITTER_MS = 30 * 60 * 1000;
const TAB_REFRESH_JITTER_MS = Math.random() * PAIRS_REFRESH_JITTER_MS;
const REFRESH_CHECK_INTERVAL_MS = 60 * 1000;

export const isPairsRefreshDue = (
  timestamp: number,
  now: number,
  jitterMs: number
): boolean =>
  !timestamp || now - timestamp >= PAIRS_REFRESH_MIN_MS + jitterMs;

// A saved list with no pairs for an exchange the user has connected is
// re-fetched once it is this old, instead of waiting for the normal refresh.
// A list saved before a venue's pairs were published would otherwise keep
// that venue's bot forms unable to resolve the pair (and so its balance) for
// up to an hour. The floor stops a venue that truly has no pairs from turning
// every page load into a full pair-list download.
export const PAIRS_MISSING_PROVIDER_RECHECK_MS = 2 * 60 * 1000;

/** Connected providers the saved pair list holds no pairs for. */
export const providersMissingPairs = (
  pairsByProvider: Record<string, Record<string, unknown>>,
  connectedProviders: readonly string[]
): string[] => {
  const held = new Set(
    Object.entries(pairsByProvider)
      .filter(([, pairs]) => Object.keys(pairs ?? {}).length > 0)
      .map(([provider]) => provider.toUpperCase())
  );
  return [
    ...new Set(
      connectedProviders.filter(
        (provider) => !!provider && !held.has(provider.toUpperCase())
      )
    ),
  ];
};

/**
 * Whether a saved pair list lacks a connected venue and is old enough to be
 * fetched again for it.
 */
export const isMissingProviderRecheckDue = (
  timestamp: number,
  now: number,
  pairsByProvider: Record<string, Record<string, unknown>>,
  connectedProviders: readonly string[]
): boolean =>
  now - timestamp >= PAIRS_MISSING_PROVIDER_RECHECK_MS &&
  providersMissingPairs(pairsByProvider, connectedProviders).length > 0;

// Helper function to organize pairs by provider in nested structure
const organizePairsByProvider = (
  pairs: TradingPair[]
): Record<string, Record<string, TradingPair>> => {
  const nested: Record<string, Record<string, TradingPair>> = {};

  pairs.forEach((pair) => {
    if (!nested[pair.exchange]) {
      nested[pair.exchange] = {};
    }
    nested[pair.exchange][pair.pair] = pair;
  });

  return nested;
};

// Helper function to convert nested structure to flat pairsByExchange for backward compatibility
export const convertToFlatPairsByExchange = (
  pairsByProvider: Record<string, Record<string, TradingPair>>
): TradingPairsByExchange => {
  const flat: TradingPairsByExchange = {};

  Object.keys(pairsByProvider).forEach((exchange) => {
    const pairs = Object.values(pairsByProvider[exchange]);
    // Sort pairs alphabetically
    flat[exchange] = pairs.sort((a, b) => a.pair.localeCompare(b.pair));
  });

  return flat;
};

export const useTradingPairsDataStore = create<TradingPairsDataState>()(
  persist(
    (set, get) => ({
      pairsByProvider: {},
      timestamp: 0,
      context: null,
      isLoading: false,
      error: null,
      initialLoaded: false,
      _hasHydrated: false,

      setPairs: (newPairs: TradingPair[], context?: string) => {
        set(() => {
          const pairsByProvider = organizePairsByProvider(newPairs);
          return {
            pairsByProvider,
            error: null,
            timestamp: Date.now(),
            context: context ?? null,
            initialLoaded: true,
          };
        });
      },

      getPairsByExchange: (exchange?: ExchangeEnum) => {
        const state = get();
        if (!exchange) {
          // Return all pairs as flat array
          return Object.values(state.pairsByProvider).flatMap((providerPairs) =>
            Object.values(providerPairs)
          );
        }
        return Object.values(state.pairsByProvider[exchange] || {});
      },

      getAllPairs: () => {
        const state = get();
        return Object.values(state.pairsByProvider).flatMap((providerPairs) =>
          Object.values(providerPairs)
        );
      },

      getPairsByExchangeFlat: () => {
        const state = get();
        return convertToFlatPairsByExchange(state.pairsByProvider);
      },

      isExpired: () =>
        isPairsRefreshDue(get().timestamp, Date.now(), TAB_REFRESH_JITTER_MS),

      clearExpiredPairs: () => {
        set(() => ({
          pairsByProvider: {},
          timestamp: 0,
          initialLoaded: false,
        }));
      },

      markStale: () => {
        logger.info(
          '[TradingPairsDataStore] Marking pairs as stale (keeping data for display)'
        );
        set({
          timestamp: 0,
          initialLoaded: false,
        });
      },

      // Bail out when the value is unchanged. Every `set` hands subscribers a
      // brand-new state object, and this store is consumed without a selector
      // (`useTradingPairsDataStore()`), so a redundant write re-renders every
      // consumer for nothing — and lets an effect that re-writes the same
      // value sustain a render loop. Same guard as authStore.setLoading.
      setLoading: (loading: boolean) => {
        if (get().isLoading === loading) return;
        set({ isLoading: loading });
      },

      setError: (error: string | null) => {
        if (get().error === error) return;
        set({ error });
      },

      setHasHydrated: (state: boolean) => set({ _hasHydrated: state }),

      clearAll: () =>
        set({
          pairsByProvider: {},
          error: null,
          isLoading: false,
          timestamp: 0,
          initialLoaded: false,
        }),

      hasData: () => {
        const state = get();
        return Object.keys(state.pairsByProvider).length > 0;
      },
    }),
    {
      name: 'trading-pairs-data-storage',
      storage: createIndexedDBStorage('trading-pairs-data-storage'),
      partialize: (state) => ({
        pairsByProvider: state.pairsByProvider,
        timestamp: state.timestamp,
        context: state.context,
      }),
      merge: (persistedState, currentState) => {
        return {
          ...currentState,
          ...(persistedState as Partial<TradingPairsDataState>),
          isLoading: false,
          error: null,
          // Always force a re-fetch after rehydation so the correct
          // trading-context pairs are loaded (matching the exchanges store
          // pattern).  Existing data is kept for display in the meantime.
          initialLoaded: false,
        };
      },
      onRehydrateStorage: () => (_state, error) => {
        if (error) {
          logger.error('[TradingPairsDataStore] Rehydration error:', error);
        }
        // Flip hasHydrated regardless of error — consumers should stop waiting
        // and let the network fetch take over even if IDB read failed.
        useTradingPairsDataStore.getState().setHasHydrated(true);
      },
    }
  )
);

// Refresh timer: once the saved list is due, mark it stale so useTradingPairs
// refetches it. The old list stays on screen until the new one arrives.
if (typeof window !== 'undefined') {
  setInterval(() => {
    try {
      const state = useTradingPairsDataStore.getState();
      if (state.timestamp && state.isExpired()) {
        state.markStale();
      }
    } catch (error) {
      logger.error('[TradingPairsDataStore] Error during refresh check:', error);
    }
  }, REFRESH_CHECK_INTERVAL_MS);
}
