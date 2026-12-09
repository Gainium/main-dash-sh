/**
 * Spec 404 — "Add from list": which pairs a coin list adds to a bot.
 */
import { describe, expect, it } from 'vitest';
import { pairsForList } from '@/components/coin-lists/pairsForList';
import { coinKey } from '@/lib/coinKey';
import type { CoinListItem } from '@/types';

const item = (base: string, quote: string): CoinListItem => ({
  symbol: `${base}${quote}`,
  name: `${base}/${quote}`,
  color: '',
  baseAsset: base,
  quoteAsset: quote,
});

const ITEMS = [
  item('BTC', 'USDT'),
  item('PEPE', 'USDT'),
  item('WIF', 'USDT'),
  item('PEPE', 'USDC'),
  item('BONK', 'USDC'),
];

describe('pairsForList (spec 404)', () => {
  it('uses the quote of the pairs already on the bot', () => {
    const r = pairsForList(['pepe', 'bonk'], ITEMS, ['BTCUSDT'], new Set());
    expect(r.quote).toBe('USDT');
    expect(r.add).toEqual(['PEPEUSDT']);
    expect(r.missing).toEqual(['BONK']);
  });

  it('an anchor quote from the form wins', () => {
    const r = pairsForList(['PEPE', 'BONK'], ITEMS, [], new Set(), 'USDC');
    expect(r.add).toEqual(['PEPEUSDC', 'BONKUSDC']);
  });

  it('defaults to USDT when the bot has no pair yet', () => {
    expect(pairsForList(['WIF'], ITEMS, [], new Set()).add).toEqual([
      'WIFUSDT',
    ]);
  });

  it('skips blacklisted coins and pairs already selected', () => {
    const r = pairsForList(
      ['PEPE', 'WIF', 'BTC'],
      ITEMS,
      ['BTCUSDT'],
      new Set(['PEPE'])
    );
    expect(r.add).toEqual(['WIFUSDT']);
    expect(r.skipped).toEqual(['PEPE']);
  });

  it("the list's quote beats the bot's pairs, the form's anchor beats both", () => {
    expect(
      pairsForList(['PEPE'], ITEMS, ['BTCUSDT'], new Set(), undefined, 'USDC')
        .add
    ).toEqual(['PEPEUSDC']);
    expect(
      pairsForList(['PEPE'], ITEMS, [], new Set(), 'USDT', 'USDC').add
    ).toEqual(['PEPEUSDT']);
  });

  it('matches futures contracts that carry a size multiplier', () => {
    const futures = [item('1000PEPE', 'USDT'), item('SHIB1000', 'USDT')];
    const r = pairsForList(['PEPE', 'SHIB'], futures, [], new Set());
    expect(r.add).toEqual(['1000PEPEUSDT', 'SHIB1000USDT']);
    expect(
      pairsForList(['PEPE'], futures, [], new Set(['PEPE'])).skipped
    ).toEqual(['PEPE']);
  });
});

describe('coinKey (spec 404)', () => {
  it('drops a contract multiplier, keeps real names', () => {
    expect(coinKey('1000PEPE')).toBe('PEPE');
    expect(coinKey('1MBABYDOGE')).toBe('BABYDOGE');
    expect(coinKey('SHIB1000')).toBe('SHIB');
    expect(coinKey('1000000MOG')).toBe('MOG');
    for (const keep of ['1INCH', 'KAVA', 'MOG', 'C98', 'A8', 'BTC']) {
      expect(coinKey(keep)).toBe(keep);
    }
  });
});
