import { describe, expect, test } from 'vitest';

import { buildDealJournalEntry } from '@/features/deals/actions/dealJournal';
import { dealRefFromTrade } from '@/features/deals/actions/dealRef';
import {
  transformTradeItemToOpenTrade,
  type TradeItem,
} from '@/lib/utils/tradeItemToOpenTrade';

/**
 * The Trading page's Trades list hands its rows to the deal actions through
 * `transformTradeItemToOpenTrade`. The funds dialog decides spot vs futures
 * sizing from `dealRefFromTrade(row).futures`; a futures deal read as spot
 * gets the spot wallet's balance as a ceiling (spec 180 §3).
 */

const tradeItem = (over: Partial<TradeItem>): TradeItem => ({
  id: 'deal-1',
  type: 'Terminal',
  symbol: 'BTC/USDT',
  baseAsset: 'BTC',
  quoteAsset: 'USDT',
  strategy: 'LONG',
  status: 'open',
  exchange: 'binanceUsdm',
  exchangeUUID: 'uuid-1',
  botId: 'bot-1',
  currentBalance: { base: 0.1, quote: 0 },
  usage: { current: { base: 0.1, quote: 5000 } },
  levels: { complete: 1, all: 1 },
  created: Date.now() - 60_000,
  ...over,
});

describe('Trading page rows carry the deal market type to the deal actions', () => {
  test('a futures Terminal deal is futures for the funds dialog', () => {
    const row = transformTradeItemToOpenTrade(
      tradeItem({
        futures: true,
        settings: { futures: true } as TradeItem['settings'],
      }),
    );
    expect(dealRefFromTrade(row).futures).toBe(true);
  });

  test('a futures bot deal is futures for the funds dialog', () => {
    const row = transformTradeItemToOpenTrade(
      tradeItem({ type: 'DCA', futures: true }),
    );
    expect(dealRefFromTrade(row).futures).toBe(true);
  });

  test('a hedge row that sets no flag still journals as futures', () => {
    // Hedge rows carry no `futures`; the journal falls back to `dealType`.
    const row = transformTradeItemToOpenTrade(tradeItem({ type: 'Hedge DCA' }));
    expect(buildDealJournalEntry(row, []).marketType).toBe('futures');
  });

  test('a spot deal stays spot', () => {
    const row = transformTradeItemToOpenTrade(
      tradeItem({ exchange: 'binance', futures: false }),
    );
    expect(dealRefFromTrade(row).futures).toBe(false);
  });
});
