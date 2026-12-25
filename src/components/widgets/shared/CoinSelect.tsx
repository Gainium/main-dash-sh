import { useTradingPairsFromContext } from '@/contexts/ExchangeDataContext';
import { coinKey, useBlacklistedCoins } from '@/hooks/useCoinLists';
import {
  useOptionalBotFormContext,
  useOptionalBotFormPick,
  useOptionalBotFormStoreApi,
} from '@/contexts/bots/form/BotFormProvider';
import { BotFormQueryContext } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import { type AssetClass, type TradingPair } from '@/hooks/useTradingPairs';
import {
  hasPairMarketDataProvider,
  usePairMarketData,
  type PairRoiContext,
} from '@/lib/pairMarketData';
import { useStarredPairsStore } from '@/stores/starredPairsStore';
import { isQuoteSwitch, quoteAmountResets } from '@/utils/pairPicker';
import { normalizePairKey, resolveStoredPairSymbol } from '@/utils/pairs';
import { BotTypesEnum, StrategyEnum, type CoinListItem } from '@/types';
import { ArrowRightLeft, X as CloseIcon, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import CoinIcon from './CoinIcon';
import CoinPair from './CoinPair';
import { ListModal, type ListModalSortOption } from './ListModal';
import { PairPickerDialog, type PairPickerRow } from './PairPickerDialog';

// The screener-backed fields (loading together).
const MARKET_FIELDS = [
  'price',
  'change1h',
  'change24h',
  'change7d',
  'change30d',
  'volume24h',
  'marketCap',
  'marketCapRank',
  'volatility',
] as const;
import { usePairPickerLimits } from './usePairPickerLimits';

const NO_TOP_KEYS = [] as const;
const NO_PAIR_ITEMS: CoinListItem[] = [];
const STRATEGY_KEY = ['strategy'] as const;

const PAIR_SORT_OPTIONS: ListModalSortOption[] = [
  { value: 'marketcap', label: 'By market cap' },
  { value: 'roi', label: 'By ROI' },
  { value: 'volume', label: 'By 24h volume' },
  { value: 'change', label: 'By 24h change' },
  { value: 'volatility', label: 'By volatility' },
  { value: 'rsi', label: 'By RSI' },
  { value: 'alpha', label: 'A–Z' },
];

export interface CoinFilterPairMetadata {
  bySelectionSymbol: Record<string, TradingPair>;
  byPair: Record<string, TradingPair>;
}

export interface CoinFilterHelperToken {
  token: string;
  label: string;
  description?: string;
}

export interface CoinFilterProps {
  selectedCoins: string[];
  onCoinToggle: (coinSymbol: string) => void;
  onRemoveCoin: (coinSymbol: string) => void;
  mode?: 'coins' | 'pairs';
  /** Provider identifier (e.g. BINANCE). When supplied we filter pairs to that exchange */
  /* exchangeProvider?: string; */
  /** Bulk-add several pasted pairs; returns a message to show in the dialog. */
  onPairsPaste?: (raw: string) => string | undefined;
  helperTokens?: CoinFilterHelperToken[];
  shouldShowAddButton?: boolean;
  showAllOption?: boolean;
  /**
   * Constrains the add-pairs modal to candidates sharing one asset with
   * the already-selected pairs: the quote asset for longs, the base asset
   * for shorts/coinm. Only applied while *adding* (not when replacing the
   * single pair, which may legitimately switch quote). Null = no filter.
   */
  pairFilter?: { dimension: 'base' | 'quote'; anchor: string } | null;
  /**
   * Clears the whole selection. Wired to the filter chip's ✕ — removing
   * the locked quote/base means dropping the current pairs so the user
   * can start over with a different anchor.
   */
  onClearSelection?: () => void;
  /**
   * Clicking a selected pair chip's body (not the remove/change button)
   * fires this with the chip's selection symbol (e.g. `BTC-USDT`). Used
   * to switch the form chart to that pair. Pairs mode only; omit to keep
   * chips non-interactive.
   */
  onPairClick?: (selectionSymbol: string) => void;
  /**
   * Pairs mode: offer only these pairs (any separator / case) in the add
   * and change dialog — e.g. a subset of a bot's own pairs. Omit to offer
   * every pair of the exchange.
   */
  allowedPairs?: readonly string[];
  /**
   * Replace the only chip's pair (the change dialog) through the caller
   * instead of writing the bot form's pair — for a picker that edits its
   * own selection.
   */
  onReplaceCoin?: (previous: string, next: string) => void;
  /** Stacking order of the pick dialog (e.g. above another dialog). */
  modalZIndex?: number;
  /**
   * Pairs mode: the pairs to offer, for a picker used outside the bot form
   * (see `buildExchangePairItems`). Omit to offer the bot form's current
   * exchange pairs.
   */
  pairItems?: CoinListItem[];
  /** The plan's pair limit — caps the table picker's "Select all matching". */
  maxPairs?: number;
  /**
   * Bulk add for the table picker's "Select all matching"; returns a message
   * to show in the dialog. Falls back to `onPairsPaste`.
   */
  onAddPairs?: (symbols: string[]) => string | undefined;
  /** Removes several pairs at once (the table picker's select-all, unticked). */
  onRemovePairs?: (symbols: string[]) => void;
  /**
   * Coins mode: offer only these assets (any case), e.g. one exchange's quote
   * assets. Omit to offer every asset of every exchange.
   */
  coinSymbols?: readonly string[];
}

export const CoinFilter: React.FC<CoinFilterProps> = ({
  selectedCoins,
  onCoinToggle,
  onRemoveCoin,
  mode = 'coins',
  /* exchangeProvider, */
  onPairsPaste,
  helperTokens,
  shouldShowAddButton = true,
  showAllOption = true,
  pairFilter,
  onClearSelection,
  onPairClick,
  allowedPairs,
  onReplaceCoin,
  modalZIndex,
  pairItems: pairItemsProp,
  maxPairs,
  onAddPairs,
  onRemovePairs,
  coinSymbols,
}) => {
  const [showCoinDialog, setShowCoinDialog] = useState(false);
  // When the dialog is opened via the change/swap icon on the only chip,
  // picking a new coin must REPLACE the existing one, not toggle in a
  // second selection. We capture the symbol being replaced so the
  // handler can ignore stale parent closures (handleCoinToggle reads
  // `pairs` from a captured ref and would write `[old, new]`).
  const [replacingSymbol, setReplacingSymbol] = useState<string | null>(null);
  const [showAllSelected, setShowAllSelected] = useState(false);
  // Asset-class filter for the picker modal (crypto / stocks / metals / …).
  const [selectedAssetClass, setSelectedAssetClass] = useState<
    AssetClass | 'all'
  >('all');

  // Sort + favorites for the pair selector. Market-data sort is cloud
  // only (provider-injected); favorites are local (Zustand + localStorage).
  const [sortMode, setSortMode] = useState('marketcap');
  const [favoritesFirst, setFavoritesFirst] = useState(false);
  // Provider-optional: outside the bot form the picker edits its own
  // selection through the callbacks (`onReplaceCoin`) and `pairItems`.
  const updateFormData = useOptionalBotFormContext()?.updateFormData;
  // Only the fields this picker reads (type + direction) — not every keystroke.
  const formData = useOptionalBotFormPick(NO_TOP_KEYS, STRATEGY_KEY);

  // Surface the curated ROI that matches the bot form's risk-profile
  // cards: DCA & Combo read the DCA leaderboard, Grid reads grid; the
  // direction comes from the form's current strategy.
  const dcaStrategy = (formData.dca as { strategy?: StrategyEnum })?.strategy;
  const comboStrategy = (formData.combo as { strategy?: StrategyEnum })
    ?.strategy;
  const gridStrategy = (formData.grid as { strategy?: StrategyEnum })?.strategy;
  const roiContext = useMemo<PairRoiContext>(() => {
    if (formData.type === BotTypesEnum.grid) {
      return {
        botType: 'grid',
        strategy: gridStrategy === StrategyEnum.short ? 'short' : 'long',
      };
    }
    const strat =
      formData.type === BotTypesEnum.combo ? comboStrategy : dcaStrategy;
    return {
      botType: 'dca',
      strategy: strat === StrategyEnum.short ? 'short' : 'long',
    };
  }, [formData.type, dcaStrategy, comboStrategy, gridStrategy]);

  // Only fetch market data while the dialog is open (non-blocking for the
  // bot form); the underlying queries are cached so reopening is instant.
  const { lookup: marketLookup, loading: marketLoading } = usePairMarketData(
    showCoinDialog,
    roiContext
  );
  const starredPairIds = useStarredPairsStore((s) => s.starredPairIds);
  const toggleStarredPair = useStarredPairsStore((s) => s.toggleStarredPair);

  // The quote/base constraint applies to ADDING a pair alongside the existing
  // ones — mixing quotes (long) or bases (short) within one bot is invalid.
  // It must NOT apply to REPLACING the only pair: the replacement becomes the
  // sole pair, so there is nothing left for it to be consistent with, and
  // arming the anchor there left the user staring at "No items found" for a
  // pair the exchange plainly lists.
  //
  // While it is armed, the non-matching candidates are shown DISABLED rather
  // than hidden (each row explains itself on hover) — a hidden row is
  // indistinguishable from a pair the venue doesn't offer. To change the
  // anchored asset the user clears the selection via the chip's ✕.
  // Replacing is anchor-free only while it really is a swap of the bot's one
  // pair. Once the dialog has added more (select all), the anchor is back: a
  // later pick is an add like any other, so a second quote can't slip in.
  const replaceActive = replacingSymbol !== null && selectedCoins.length <= 1;
  const filterActive = Boolean(pairFilter) && !replaceActive;

  const {
    pairsByExchange,
    isLoading: tradingPairsLoading,
    error: tradingPairsError,
    refresh: refreshTradingPairs,
  } = useTradingPairsFromContext();

  // Map base asset → normalized asset class (from the trading pairs). Used only
  // as a FALLBACK for coins mode (which is exchange-agnostic) and for the ALL
  // header. Pairs-mode items carry their own per-exchange `assetCategory` and
  // must be preferred — a base like `CAT` is a stock on Bitget but crypto on
  // OKX/Hyperliquid, so a cross-exchange base→class map would misclassify it.
  const assetCategoryByBase = useMemo<Record<string, AssetClass>>(() => {
    const map: Record<string, AssetClass> = {};
    if (!pairsByExchange) return map;
    Object.values(pairsByExchange).forEach((pairs) => {
      pairs.forEach((pair) => {
        const base = pair.baseAsset?.name?.toUpperCase();
        if (base && pair.assetCategory && !map[base]) {
          map[base] = pair.assetCategory;
        }
      });
    });
    return map;
  }, [pairsByExchange]);

  const [isRetrying, setIsRetrying] = useState(false);

  const handleRetryPairs = useCallback(async () => {
    setIsRetrying(true);
    try {
      await refreshTradingPairs();
    } finally {
      setIsRetrying(false);
    }
  }, [refreshTradingPairs]);

  /* const normalizedProvider = exchangeProvider?.toUpperCase(); */
  const isPairsMode = mode === 'pairs';

  const helperModalItems = useMemo(() => {
    if (!isPairsMode || !helperTokens?.length) {
      return [] as CoinListItem[];
    }

    return helperTokens.map((token) => ({
      symbol: token.token.toUpperCase(),
      name: token.label,
      color: 'var(--color-primary)',
      ...(token.description ? { subtitle: token.description } : {}),
      isHelper: true,
    }));
  }, [helperTokens, isPairsMode]);
  // Show every pair the current exchange supports — match legacy
  // behavior. The previous redesign-only filter narrowed the modal to
  // pairs sharing the first pair's quote (long / futures) or base
  // (short / coinm). That hid valid candidates whenever the user was
  // *replacing* the only pair, especially when a stale `formData.pair`
  // (e.g. last-used `BTCUSDC` on the terminal) silently constrained
  // the search to USDC. Any "single quote currency per bot" constraint
  // should be enforced at submit time, not by hiding pairs from search.
  const botFormQuery = React.useContext(BotFormQueryContext);
  const pairItems = pairItemsProp ?? botFormQuery?.pairItems ?? NO_PAIR_ITEMS;

  // Pairs mode has ONE picker (spec 115): the pair dialog, for adding and for
  // changing a pair alike. Where the bot holds a single pair (no add button:
  // grid, terminal, single-pair-only bots) picking a row swaps the pair.
  // Limits are computed whenever it's mounted so the leverage query is warm
  // before the dialog opens.
  const tablePicker = isPairsMode;
  const singlePick = isPairsMode && !shouldShowAddButton;
  const tableDialogOpen = isPairsMode && showCoinDialog;
  const pairMetadata = botFormQuery?.pairMetadata;
  const formStore = useOptionalBotFormStoreApi();
  // The quote of the pair a single-pick form is about to replace. A picker
  // given its own `pairItems` (an indicator's source) isn't picking the form's
  // pair, so it leaves the form's amounts alone.
  const replacedSymbol =
    singlePick && !pairItemsProp && selectedCoins.length === 1
      ? selectedCoins[0]
      : undefined;
  const replacedPair = replacedSymbol
    ? (pairMetadata?.bySelectionSymbol?.[replacedSymbol] ??
      pairMetadata?.byPair?.[replacedSymbol])
    : undefined;
  const replacedQuote = replacedPair?.quoteAsset?.name ?? null;
  const pairLimits = usePairPickerLimits(
    tablePicker,
    tableDialogOpen,
    pairMetadata?.bySelectionSymbol,
    replacedQuote
  );
  // Amounts typed in the old quote mean something else in the new one, so a
  // switch empties them (spec 205). Written before the pair, in the same tick:
  // nothing keyed on the new pair ever sees the old number.
  const clearAmountsOnQuoteSwitch = useCallback(
    (nextSymbol: string) => {
      const nextQuote =
        pairMetadata?.bySelectionSymbol?.[nextSymbol]?.quoteAsset?.name;
      if (!formStore || !isQuoteSwitch(replacedQuote, nextQuote)) return;
      const form = formStore.getState().formData;
      const isGrid = form.type === BotTypesEnum.grid;
      const slice = form.type === BotTypesEnum.combo ? form.combo : form.dca;
      for (const [field, value] of quoteAmountResets(slice, isGrid)) {
        updateFormData?.(
          field as Parameters<typeof updateFormData>[0],
          value as Parameters<typeof updateFormData>[1]
        );
      }
    },
    [formStore, pairMetadata, replacedQuote, updateFormData]
  );

  const coinItems = useMemo(() => {
    if (isPairsMode || !pairsByExchange) {
      return [] as CoinListItem[];
    }

    const symbols = new Set<string>();
    const items: CoinListItem[] = [];

    Object.values(pairsByExchange).forEach((pairs) => {
      pairs.forEach((pair) => {
        const addSymbol = (symbol?: string) => {
          const normalizedSymbol = symbol?.toUpperCase();
          if (!normalizedSymbol || symbols.has(normalizedSymbol)) {
            return;
          }
          symbols.add(normalizedSymbol);
          items.push({
            symbol: normalizedSymbol,
            name: normalizedSymbol,
            color: 'var(--color-primary)',
          });
        };

        addSymbol(pair.baseAsset?.name);
        addSymbol(pair.quoteAsset?.name);
      });
    });

    const offered = coinSymbols
      ? new Set(coinSymbols.map((c) => c.toUpperCase()))
      : null;
    return items
      .filter((item) => !offered || offered.has(item.symbol))
      .sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [isPairsMode, pairsByExchange, coinSymbols]);

  // Mark candidates that don't share the anchor asset (quote for longs, base
  // for shorts/coinm) with the current selection. They stay in the list but
  // become unpickable and carry the reason as a tooltip — removing them
  // outright made a valid, listed pair look like it wasn't offered at all.
  const allowedKeys = useMemo(
    () =>
      allowedPairs ? new Set(allowedPairs.map((p) => normalizePairKey(p))) : null,
    [allowedPairs]
  );
  // Spec 404: in a bot form (or the terminal) a coin on the user's blacklist
  // cannot be picked — the engine would refuse every deal on it. Other
  // pickers (filters, reports) are not bot forms and leave it alone.
  const blacklisted = useBlacklistedCoins();
  const filteredPairItems = useMemo(() => {
    const allowed = allowedKeys
      ? pairItems.filter((item) => allowedKeys.has(normalizePairKey(item.symbol)))
      : pairItems;
    const offered =
      botFormQuery && blacklisted.size
        ? allowed.map((item) =>
            item.baseAsset && blacklisted.has(coinKey(item.baseAsset))
              ? {
                  ...item,
                  disabledReason: `${coinKey(item.baseAsset)} is on your blacklist`,
                }
              : item
          )
        : allowed;
    if (!pairFilter || !filterActive) {
      return offered;
    }
    const anchor = pairFilter.anchor.toUpperCase();
    const dimensionLabel = pairFilter.dimension === 'base' ? 'base' : 'quote';
    const reason =
      `This bot's pairs all share the ${dimensionLabel} asset ${anchor}. ` +
      `Remove the ${anchor} chip above to start over with a different one.`;
    return offered.map((item) => {
      const asset =
        pairFilter.dimension === 'base' ? item.baseAsset : item.quoteAsset;
      return asset?.toUpperCase() === anchor || item.disabledReason
        ? item
        : { ...item, disabledReason: reason };
    });
  }, [
    pairItems,
    pairFilter,
    filterActive,
    allowedKeys,
    botFormQuery,
    blacklisted,
  ]);

  const modalItems = useMemo(() => {
    if (isPairsMode) {
      return [...helperModalItems, ...filteredPairItems] as CoinListItem[];
    }
    return coinItems;
  }, [coinItems, helperModalItems, isPairsMode, filteredPairItems]);

  const VISIBLE_SELECTION_LIMIT = 10;

  const displayedSelectedCoins = useMemo(() => {
    if (showAllSelected || selectedCoins.length <= VISIBLE_SELECTION_LIMIT) {
      return selectedCoins;
    }
    return selectedCoins.slice(0, VISIBLE_SELECTION_LIMIT);
  }, [selectedCoins, showAllSelected]);

  const hiddenCount = selectedCoins.length - displayedSelectedCoins.length;
  const canCollapse =
    showAllSelected && selectedCoins.length > VISIBLE_SELECTION_LIMIT;

  useEffect(() => {
    if (selectedCoins.length <= VISIBLE_SELECTION_LIMIT && showAllSelected) {
      setShowAllSelected(false);
    }
  }, [selectedCoins.length, showAllSelected]);

  const itemLookup = useMemo(() => {
    return modalItems.reduce<Record<string, CoinListItem>>((acc, item) => {
      acc[item.symbol] = item;
      return acc;
    }, {});
  }, [modalItems]);

  // Prepare items for the ListModal based on mode
  const listModalItems = useMemo(() => {
    const header = {
      symbol: 'ALL',
      name: isPairsMode ? 'All Pairs' : 'All Coins',
      icon: '📊',
      color: 'var(--color-primary)',
      subtitle: isPairsMode ? 'All trading pairs' : 'All assets',
      assetCategory: undefined as AssetClass | undefined,
    } as const;

    if (modalItems.length === 0) {
      return showAllOption ? [header] : [];
    }

    return [
      ...(showAllOption ? [header] : []),
      ...modalItems.map((item) => {
        // Enrich pairs with provider market data (marketcap / volume /
        // change / curated ROI) and the local favorite flag. Coins,
        // helpers and the ALL header get no enrichment (lookup → null).
        const datum =
          isPairsMode && item.baseAsset ? marketLookup(item.baseAsset) : null;
        // Tag with normalized asset class. Prefer the item's OWN per-exchange
        // class (pairs mode carries it); fall back to the cross-exchange
        // base→class map only for coins mode / helpers, which have none.
        const classKey = (item.baseAsset ?? item.symbol)?.toUpperCase();
        const assetCategory =
          item.assetCategory ??
          (classKey ? assetCategoryByBase[classKey] : undefined);
        return {
          symbol: item.symbol,
          name: item.name,
          icon: '',
          color: item.color,
          assetCategory,
          // Preserve the canonical flag (false is meaningful; undefined =>
          // canonical) so the picker's "Canonical only" toggle can filter.
          isCanonical: item.isCanonical,
          // Forward the venue so the modal's CoinIcon can venue-gate
          // tokenized-stock ticker normalization (Bitget reality / Bybit spot).
          ...(item.exchange ? { exchange: item.exchange } : {}),
          ...(item.baseAsset && item.quoteAsset
            ? { baseAsset: item.baseAsset, quoteAsset: item.quoteAsset }
            : {}),
          // Human-readable base-asset name → shown under the ticker in the
          // modal's pair rows (falls back to the ticker when unresolved).
          ...(item.baseDisplayName
            ? { baseDisplayName: item.baseDisplayName }
            : {}),
          ...(item.baseLabel ? { baseLabel: item.baseLabel } : {}),
          ...(item.subtitle ? { subtitle: item.subtitle } : {}),
          ...(item.isHelper ? { isHelper: true } : {}),
          ...(item.disabledReason
            ? { disabledReason: item.disabledReason }
            : {}),
          // Spread all provider fields (price, marketCap, volume, the
          // change windows, volatility, rsi, roi). Undefined values are
          // harmless — every consumer guards with `!= null`.
          ...(datum ?? {}),
          ...(isPairsMode && !item.isHelper
            ? { isFavorite: starredPairIds.has(item.symbol) }
            : {}),
        };
      }),
    ];
  }, [
    modalItems,
    isPairsMode,
    showAllOption,
    marketLookup,
    starredPairIds,
    assetCategoryByBase,
  ]);

  const listModalItemsBySymbol = useMemo(
    () => new Map(listModalItems.map((item) => [item.symbol, item])),
    [listModalItems]
  );

  // Asset classes actually present among the modal items (drives which filter
  // chips render). Missing class counts as crypto.
  const availableAssetClasses = useMemo<AssetClass[]>(() => {
    const present = new Set<AssetClass>();
    listModalItems.forEach((item) => {
      if (item.symbol === 'ALL') return;
      present.add(item.assetCategory ?? 'crypto');
    });
    return Array.from(present);
  }, [listModalItems]);

  // Only surface the market-data sort dropdown when the provider actually
  // returned data (cloud build). In sh the lookup is empty, so the
  // selector keeps its incoming (alphabetical) order and hides the
  // dropdown — favorites still work since they're local.
  const hasMarketData = useMemo(
    () =>
      isPairsMode &&
      modalItems.some((item) =>
        item.baseAsset ? marketLookup(item.baseAsset) != null : false
      ),
    [isPairsMode, modalItems, marketLookup]
  );

  const pickerRows = useMemo<PairPickerRow[]>(() => {
    if (!tablePicker) return [];
    const rows: PairPickerRow[] = [];
    for (const item of filteredPairItems) {
      if (!item.baseAsset || !item.quoteAsset) continue;
      const enriched = listModalItemsBySymbol.get(item.symbol);
      if (!enriched) continue;
      const { pending, ...limits } = pairLimits(item.symbol) ?? {};
      // "Loading…" for a value whose source hasn't answered yet.
      const loading: PairPickerRow['loading'] = { ...(pending ?? {}) };
      const datum = enriched as Partial<Record<string, unknown>>;
      if (marketLoading?.market) {
        for (const f of MARKET_FIELDS) {
          if (datum[f] == null) loading[f] = true;
        }
      }
      if (marketLoading?.roi && datum['roi'] == null) loading['roi'] = true;
      if (marketLoading?.rsi && datum['rsi'] == null) loading['rsi'] = true;
      rows.push({
        ...enriched,
        baseAsset: item.baseAsset,
        quoteAsset: item.quoteAsset,
        ...limits,
        ...(Object.keys(loading).length ? { loading } : {}),
      });
    }
    return rows;
  }, [
    tablePicker,
    filteredPairItems,
    listModalItemsBySymbol,
    pairLimits,
    marketLoading,
  ]);

  // "Select all matching" goes through the form's bulk-add path, which owns
  // the anchor and plan-limit rules and their messages.
  const handleAddMany = useCallback(
    (symbols: string[]) =>
      onAddPairs
        ? onAddPairs(symbols)
        : onPairsPaste?.(symbols.join('\n')),
    [onAddPairs, onPairsPaste]
  );

  const isLastCoin = selectedCoins.length === 1;
  const changeLabel = isPairsMode ? 'Change pair' : 'Change coin';

  // The change icon opens the same dialog as "Add pairs", as a replace:
  // no quote/base anchor (the pick becomes the only pair, so there is
  // nothing to stay consistent with) and a pick swaps the pair.
  const openChangeDialog = (symbol: string) => {
    setReplacingSymbol(symbol);
    setShowCoinDialog(true);
  };

  const handleDialogClose = useCallback(() => {
    setShowCoinDialog(false);
    setReplacingSymbol(null);
    setSelectedAssetClass('all');
  }, []);

  // When the dialog was opened in replace mode, picking any coin must
  // atomically swap the previous symbol for the new one. We bypass the
  // toggle callback chain here because `handleCoinToggle` in the bot
  // form reads `pairs` from a captured closure — calling remove + add
  // in the same tick would write `[old, new]` instead of `[new]`.
  //
  // Memoized so the ListModal rows (React.memo) don't all re-render on
  // every selection toggle — only the row whose selected state changed.
  const handleDialogToggle = useCallback(
    (symbol: string) => {
      // Single-pair pickers swap the current pair for the picked one.
      const replaceFrom = replaceActive
        ? replacingSymbol
        : singlePick && selectedCoins.length === 1
          ? selectedCoins[0]
          : null;
      if (replaceFrom != null) {
        if (symbol === replaceFrom) {
          handleDialogClose();
          return;
        }
        if (onReplaceCoin) {
          clearAmountsOnQuoteSwitch(symbol);
          onReplaceCoin(replaceFrom, symbol);
          handleDialogClose();
          return;
        }
        // The dialog items use a dashed selectionSymbol (e.g. `BTC-USDT`),
        // but the rest of the form keys `pairMetadata` by the undashed
        // form (`BTCUSDT`). Without normalizing here the downstream
        // `pairMetadata[pair]` lookup misses → BotChart never receives a
        // symbol prop → chart stays on the old pair, backtest button stays
        // disabled. The regular add-pair flow goes through `normalizePair`
        // in basic-settings; bypassing it for atomic replace skipped that
        // step.
        //
        // Contract pairs are the exception: their selectionSymbol IS the
        // exchange-native symbol (`BTCUSD_PERP`), and stripping its separators
        // would produce a symbol the exchange rejects. `resolveStoredPairSymbol`
        // keeps those verbatim and normalizes everything else exactly as before.
        const item = itemLookup[symbol];
        const stored = resolveStoredPairSymbol(
          symbol,
          // Without both assets we can't tell the two shapes apart — fall
          // through to the historical normalization rather than guess.
          item?.baseAsset && item?.quoteAsset
            ? {
                pair: symbol,
                baseAsset: { name: item.baseAsset },
                quoteAsset: { name: item.quoteAsset },
              }
            : null
        );
        clearAmountsOnQuoteSwitch(symbol);
        // Atomic single-write replacement.
        updateFormData?.('pair', [stored]);
        handleDialogClose();
        return;
      }
      onCoinToggle(symbol);
      if (singlePick) handleDialogClose();
    },
    [
      replaceActive,
      replacingSymbol,
      singlePick,
      selectedCoins,
      handleDialogClose,
      clearAmountsOnQuoteSwitch,
      updateFormData,
      onCoinToggle,
      onReplaceCoin,
      itemLookup,
    ]
  );

  const handleToggleFavoritesFirst = useCallback(
    () => setFavoritesFirst((v) => !v),
    []
  );

  const renderRemoveOrChange = (symbol: string, label: string) =>
    isLastCoin ? (
      <button
        type="button"
        onClick={() => openChangeDialog(symbol)}
        className="text-muted-foreground hover:text-foreground transition-colors"
        aria-label={changeLabel}
      >
        <ArrowRightLeft className="h-4 w-4" />
      </button>
    ) : (
      <button
        type="button"
        onClick={() => onRemoveCoin(symbol)}
        className="text-muted-foreground hover:text-destructive transition-colors"
        aria-label={`Remove ${label}`}
      >
        <CloseIcon className="h-4 w-4" />
      </button>
    );

  const renderSelectedItem = (symbol: string, index: number) => {
    if (symbol === 'ALL') {
      return (
        <div
          key={`ALL-${index}`}
          className="bg-muted rounded-lg p-xs flex items-center gap-xs min-w-0"
        >
          <div className="flex items-center gap-xs flex-1 min-w-0">
            <CoinIcon symbol="ALL" size="w-4 h-4" />
            <span className="text-foreground text-xs font-medium truncate">
              {isPairsMode ? 'All pairs' : 'All coins'}
            </span>
          </div>
          {selectedCoins.length > 1 && (
            <button
              type="button"
              onClick={() => onRemoveCoin('ALL')}
              className="text-muted-foreground hover:text-destructive transition-colors"
              aria-label="Remove All"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      );
    }

    const item = itemLookup[symbol];

    if (isPairsMode) {
      // Prefer the item's own assets. Splitting the selection symbol on `-`
      // only works for reconstructable pairs (`BTC-USDT`); a contract pair IS
      // its native symbol (`BTCUSD_260925`, `BTCMU26`), which has no `-` — the
      // split handed the whole symbol to the base icon and `?` to the quote,
      // so every COIN-M chip rendered as a blank coin plus a question mark.
      const [splitBase = '?', splitQuote = '?'] = symbol.split('-');
      const baseAsset = item?.baseAsset ?? splitBase;
      const quoteAsset = item?.quoteAsset ?? splitQuote;
      // A stock keeps the exchange's own spelling (`rSPY/USDT`), as its
      // picker row does; `name` is the upper-cased form used for matching.
      const label =
        item?.baseLabel && item.quoteAsset
          ? `${item.baseLabel}/${item.quoteAsset}`
          : (item?.name ?? `${baseAsset}/${quoteAsset}`);
      const pairBody = (
        <>
          <CoinPair
            baseAsset={baseAsset}
            quoteAsset={quoteAsset}
            assetClass={
              item?.assetCategory ?? assetCategoryByBase[baseAsset.toUpperCase()]
            }
            exchange={item?.exchange}
            iconSize="sm"
            showText={false}
          />
          <span className="text-foreground text-xs font-medium truncate">
            {label}
          </span>
        </>
      );
      return (
        <div
          key={`${symbol}-${index}`}
          className="bg-muted rounded-lg p-xs flex items-center gap-xs min-w-0"
        >
          {onPairClick ? (
            <button
              type="button"
              onClick={() => onPairClick(symbol)}
              className="flex items-center gap-xs flex-1 min-w-0 text-left cursor-pointer hover:opacity-80 transition-opacity"
              title={`Show ${label} on chart`}
              aria-label={`Show ${label} on chart`}
            >
              {pairBody}
            </button>
          ) : (
            <div className="flex items-center gap-xs flex-1 min-w-0">
              {pairBody}
            </div>
          )}
          {renderRemoveOrChange(symbol, label)}
        </div>
      );
    }

    const label = item?.name ?? symbol;
    return (
      <div
        key={`${symbol}-${index}`}
        className="bg-muted rounded-lg p-xs flex items-center gap-xs min-w-0"
      >
        <div className="flex items-center gap-xs flex-1 min-w-0">
          <CoinIcon
            symbol={symbol}
            size="w-4 h-4"
            assetClass={
              item?.assetCategory ?? assetCategoryByBase[symbol.toUpperCase()]
            }
            exchange={item?.exchange}
          />
          <span className="text-foreground text-xs font-medium truncate">
            {label}
          </span>
        </div>
        {renderRemoveOrChange(symbol, label)}
      </div>
    );
  };

  const addButtonLabel = isPairsMode
    ? tradingPairsLoading
      ? 'Loading pairs…'
      : 'Add pairs'
    : 'Add coins';

  return (
    <>
      {/* Coins Section — no surface of its own (DESIGN_SYSTEM §3): the
          selected items are muted chips on the host's surface. */}
      <div className="space-y-sm">
        {isPairsMode && tradingPairsError && (
          <div className="flex items-center gap-sm text-xs text-destructive">
            <span>
              {tradingPairsError.message || 'Failed to load trading pairs.'}
            </span>
            <button
              type="button"
              onClick={handleRetryPairs}
              disabled={isRetrying}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-accent transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${isRetrying ? 'animate-spin' : ''}`}
              />
              {isRetrying ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        )}
        {isPairsMode && tradingPairsLoading && (
          <div className="flex items-center gap-xs text-xs text-muted-foreground">
            <span className="inline-flex h-3 w-3 animate-spin rounded-full border border-border border-t-transparent" />
            <span>Loading trading pairs…</span>
          </div>
        )}

        <div className="space-y-xs">
          {/* Selected Coins */}
          <div className="flex flex-wrap gap-xs">
            {displayedSelectedCoins.map(renderSelectedItem)}

            {hiddenCount > 0 && !showAllSelected && (
              <button
                type="button"
                onClick={() => setShowAllSelected(true)}
                className="border border-dashed border-border rounded-lg px-3 py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
                aria-label={`Show ${hiddenCount} more selected ${isPairsMode ? 'pairs' : 'coins'}`}
              >
                + Load all ({hiddenCount} more)
              </button>
            )}

            {canCollapse && (
              <button
                type="button"
                onClick={() => setShowAllSelected(false)}
                className="border border-border rounded-lg px-3 py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Show fewer selected items"
              >
                Show less
              </button>
            )}

            {isPairsMode &&
              tradingPairsLoading &&
              selectedCoins.length === 0 && (
                <div className="flex items-center gap-xs rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground animate-pulse">
                  <span className="inline-flex h-2 w-2 rounded-full bg-muted-foreground/60" />
                  <span>Preparing available pairs…</span>
                </div>
              )}

            {/* Add Items Button */}
            {(shouldShowAddButton ||
              (!shouldShowAddButton && selectedCoins.length === 0)) && (
              <button
                onClick={() => setShowCoinDialog(true)}
                className="border border-border rounded-lg p-xs flex items-center gap-xs text-muted-foreground hover:text-foreground hover:border-primary transition-all disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isPairsMode && tradingPairsLoading}
                aria-busy={isPairsMode && tradingPairsLoading}
              >
                <svg
                  className="w-4 h-4"
                  fill="currentColor"
                  viewBox="0 0 20 20"
                >
                  <path
                    fillRule="evenodd"
                    d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z"
                    clipRule="evenodd"
                  />
                </svg>
                <span className="text-xs">{addButtonLabel}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Selection Modal */}
      {tableDialogOpen ? (
        <PairPickerDialog
          {...(modalZIndex !== undefined ? { zIndex: modalZIndex } : {})}
          isOpen
          onClose={handleDialogClose}
          title={
            singlePick || replacingSymbol !== null
              ? 'Select Pair'
              : 'Select Pairs'
          }
          singlePick={singlePick}
          hasMarketData={hasPairMarketDataProvider()}
          {...(onRemovePairs ? { onRemoveMany: onRemovePairs } : {})}
          rows={pickerRows}
          selectedItems={selectedCoins}
          onItemToggle={handleDialogToggle}
          onToggleFavorite={toggleStarredPair}
          onAddMany={handleAddMany}
          {...(maxPairs !== undefined ? { maxSelectable: maxPairs } : {})}
          anchor={
            filterActive && pairFilter
              ? { dimension: pairFilter.dimension, asset: pairFilter.anchor }
              : null
          }
          isLoading={tradingPairsLoading}
        />
      ) : (
        <ListModal
        {...(modalZIndex !== undefined ? { zIndex: modalZIndex } : {})}
        isOpen={showCoinDialog && !isPairsMode}
        onClose={handleDialogClose}
        title={
          replacingSymbol !== null
            ? isPairsMode
              ? 'Change pair'
              : 'Change coin'
            : isPairsMode
              ? 'Select Pairs'
              : 'Select Coins'
        }
        items={listModalItems}
        selectedItems={selectedCoins}
        onItemToggle={handleDialogToggle}
        searchPlaceholder={isPairsMode ? 'Search pairs...' : 'Search coins...'}
        isLoading={isPairsMode && tradingPairsLoading}
        loadingMessage={
          isPairsMode
            ? 'Fetching trading pairs from your exchange…'
            : 'Preparing assets…'
        }
        selectionMode={replacingSymbol !== null ? 'single' : 'multi'}
        assetClassOptions={availableAssetClasses}
        selectedAssetClass={selectedAssetClass}
        onAssetClassChange={setSelectedAssetClass}
        enableFavorites={isPairsMode}
        onToggleFavorite={toggleStarredPair}
        favoritesFirst={favoritesFirst}
        onToggleFavoritesFirst={handleToggleFavoritesFirst}
        {...(filterActive && pairFilter
          ? {
              activeFilterLabel: pairFilter.anchor,
              activeFilterHint: `This bot's pairs all share the ${
                pairFilter.dimension === 'base' ? 'base' : 'quote'
              } asset ${pairFilter.anchor}. Pairs outside it are greyed out; clear this to start over.`,
              ...(onClearSelection ? { onClearFilter: onClearSelection } : {}),
            }
          : {})}
        {...(hasMarketData
          ? {
              sortMode,
              sortOptions: PAIR_SORT_OPTIONS,
              onSortModeChange: setSortMode,
            }
          : {})}
        {...(isPairsMode && onPairsPaste && replacingSymbol === null
          ? // Bulk add is a multi-select feature. In replace mode the bot's
            // existing pair is still selected and the cap is 1, so every
            // pasted symbol is truncated away before it can be added — the
            // handler could only ever answer "Maximum pairs to choose is 1".
            { onPaste: onPairsPaste }
          : {})}
        />
      )}
    </>
  );
};
