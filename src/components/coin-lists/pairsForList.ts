import { coinKey } from '@/lib/coinKey';
import type { CoinListItem } from '@/types';

/** Pure: which pairs a list adds, and which coins it cannot. */
export const pairsForList = (
  coins: string[],
  items: CoinListItem[],
  selected: string[],
  blacklisted: Set<string>,
  anchorQuote?: string,
  listQuote?: string
) => {
  const bySymbol = new Map(items.map((i) => [i.symbol, i]));
  let quote = (anchorQuote || listQuote)?.toUpperCase();
  if (!quote) {
    quote = selected
      .map((s) => bySymbol.get(s)?.quoteAsset?.toUpperCase())
      .find(Boolean);
  }
  if (!quote) {
    const counts = new Map<string, number>();
    for (const i of items) {
      const q = i.quoteAsset?.toUpperCase();
      if (q) counts.set(q, (counts.get(q) ?? 0) + 1);
    }
    quote = counts.has('USDT')
      ? 'USDT'
      : [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  const byBase = new Map<string, string>();
  for (const i of items) {
    if (i.quoteAsset?.toUpperCase() === quote && i.baseAsset) {
      const b = coinKey(i.baseAsset);
      if (!byBase.has(b)) byBase.set(b, i.symbol);
    }
  }
  const already = new Set(selected);
  const add: string[] = [];
  const missing: string[] = [];
  const skipped: string[] = [];
  for (const raw of coins) {
    const coin = raw.toUpperCase();
    if (blacklisted.has(coinKey(coin))) {
      skipped.push(coin);
      continue;
    }
    const sym = byBase.get(coinKey(coin));
    if (!sym) {
      missing.push(coin);
    } else if (!already.has(sym)) {
      add.push(sym);
    }
  }
  return { quote: quote ?? '', add, missing, skipped };
};
