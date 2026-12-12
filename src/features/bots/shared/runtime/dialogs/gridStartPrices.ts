import type { Prices } from '@/types';
import { normalizePairKey } from '@/utils/pairs';

type StartPriceSettings = {
  startPrice?: string;
  useStartPrice?: boolean;
};

/**
 * The two prices the grid Start dialog builds its order preview from.
 *
 * `lp` is the price the grid sits at right now: the user's custom start price
 * when one is set, otherwise the live ticker. `startPrice` is the grid's
 * anchor: the custom start price, else the bot's stored `initialPrice`, else
 * `lp`.
 *
 * A bot that has never run is stored with `initialPrice: 0`, so 0 means
 * "unset" here, as it does in the legacy dashboard. Anchoring the grid at 0
 * puts every level above the price and sizes every order at the exchange
 * minimum.
 */
export const resolveGridStartPrices = (
  settings: StartPriceSettings,
  storedInitialPrice: number | null | undefined,
  latestPrice: number
): { lp: number; startPrice: number } => {
  const customStart =
    settings.useStartPrice &&
    settings.startPrice &&
    settings.startPrice !== '0'
      ? +settings.startPrice
      : null;
  const lp = customStart ?? latestPrice;
  return { lp, startPrice: customStart ?? (storedInitialPrice || lp) };
};

/**
 * The live price the grid Start dialog previews at, or 0 when the feed has none.
 *
 * The feed keys a pair by its exchange-native symbol (`SOL-USD` on Coinbase,
 * `SOL-USDT` on OKX/KuCoin), while a new bot's form stores the
 * separator-stripped key (`SOLUSD`). Pass the native symbol from the pair's
 * metadata first. Exact matches win; otherwise the pair is compared on
 * `normalizePairKey`, the key `pairMetadata` itself is indexed by.
 */
export const findGridStartLatestPrice = (
  prices: Prices,
  exchange: string | undefined,
  pairCandidates: readonly (string | undefined | null)[]
): number => {
  if (!exchange) return 0;
  const onExchange = prices.filter((p) => p.exchange === exchange);
  const wanted = pairCandidates.filter((p): p is string => !!p);
  const keys = new Set(wanted.map(normalizePairKey));
  const row =
    wanted
      .map((pair) => onExchange.find((p) => p.symbol === pair))
      .find(Boolean) ??
    onExchange.find((p) => keys.has(normalizePairKey(p.symbol)));
  const price = Number(row?.price);
  return Number.isFinite(price) && price > 0 ? price : 0;
};

/**
 * The amount the Start dialog forwards with the chosen funding action. Every
 * such amount is derived from the live price, so none is sent without one.
 */
export const gridStartBuyAmount = (
  lp: number,
  isShort: boolean,
  diffMainAsset: number,
  diffSecondaryAsset: number
): number | undefined =>
  lp > 0 ? (!isShort ? diffMainAsset : diffSecondaryAsset) : undefined;
