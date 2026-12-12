import { expect, it as test } from 'vitest';

import type { OrderData } from '@/types';
import type { TransformedTrade } from '@/types/dcaDeal';
import { deriveTradeLevels, levelName } from '@/utils/trades/deriveTradeLevels';

const order = (o: Partial<OrderData>): OrderData =>
  ({
    dealId: 'd1',
    status: 'NEW',
    clientOrderId: 'x',
    ...o,
  }) as OrderData;

test('names each kind of order line', () => {
  expect(levelName(order({ typeOrder: 'dealTP' }))).toBe('TP');
  expect(levelName(order({ typeOrder: 'stop' }))).toBe('SL');
  expect(levelName(order({ typeOrder: 'dealTP', sl: true }))).toBe('SL');
  expect(levelName(order({ typeOrder: 'dealRegular' }))).toBe('DCA');
  expect(levelName(order({ typeOrder: 'dealGrid' }))).toBe('GRID');
  expect(levelName(order({ typeOrder: 'dealRegular', addFundsId: 'a' }))).toBe(
    'ADD'
  );
  expect(
    levelName(order({ typeOrder: 'dealRegular', reduceFundsId: 'r' }))
  ).toBe('REDUC');
  expect(levelName(order({ typeOrder: 'swap' }))).toBeUndefined();
});

test('the lines carry the name of the order that set them', () => {
  const levels = deriveTradeLevels(
    { id: 'd1' } as TransformedTrade,
    [
      order({ side: 'SELL', price: '110', typeOrder: 'dealTP' }),
      order({ side: 'BUY', price: '95', typeOrder: 'dealRegular' }),
      order({ side: 'BUY', price: '90', typeOrder: 'dealRegular' }),
    ],
    100
  );
  expect(levels).toMatchObject({
    topLine: 110,
    topName: 'TP',
    bottomLine: 95,
    bottomName: 'DCA',
  });
});
