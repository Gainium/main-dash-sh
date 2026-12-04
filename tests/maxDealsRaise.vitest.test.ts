import { describe, expect, test } from 'vitest';

import {
  asapExtraDeals,
  blockingLimits,
  countOpenDeals,
  parseDealLimit,
  quickRaiseValues,
  raiseCreditsImpact,
  raiseValuesValid,
  resolveRaise,
} from '@/components/deals/maxDealsRaise';
import { BotTypesEnum, DynamicPriceFilterDirectionEnum } from '@/types';

describe('parseDealLimit (spec 179 §1, main-app rule)', () => {
  test('empty, missing and negative are no limit', () => {
    expect(parseDealLimit('')).toBeNull();
    expect(parseDealLimit(undefined)).toBeNull();
    expect(parseDealLimit(null)).toBeNull();
    expect(parseDealLimit('-1')).toBeNull();
    expect(parseDealLimit('abc')).toBeNull();
  });
  test("'0' is a limit of zero, as on main-app", () => {
    expect(parseDealLimit('0')).toBe(0);
    expect(parseDealLimit('3')).toBe(3);
  });
});

describe('countOpenDeals', () => {
  const deals = [
    { status: 'open', symbol: 'BTCUSDT' },
    { status: 'start', symbol: 'BTCUSDT' },
    { status: 'open', symbol: 'ETHUSDT' },
    { status: 'error', symbol: 'ETHUSDT' },
    { status: 'closed', symbol: 'ETHUSDT' },
  ];
  test('bot-wide counts open + start, per pair counts open + start', () => {
    expect(countOpenDeals(deals, false)).toEqual({
      bot: 3,
      perPair: { BTCUSDT: 2, ETHUSDT: 1 },
    });
  });
  test('ignoreStartDeals drops start deals from the bot-wide count only', () => {
    expect(countOpenDeals(deals, true)).toEqual({
      bot: 2,
      perPair: { BTCUSDT: 2, ETHUSDT: 1 },
    });
  });
});

describe('blockingLimits (spec 179 §1)', () => {
  test('single-pair bot at 3/3: only the bot-wide limit, min 4', () => {
    expect(
      blockingLimits({ maxNumberOfOpenDeals: '3', maxDealsPerPair: '1' }, { bot: 3, perPair: {} }, 'BTCUSDT')
    ).toEqual([{ kind: 'bot', count: 3, saved: 3, min: 4 }]);
  });
  test('below the limit nothing blocks; unlimited never blocks', () => {
    expect(blockingLimits({ maxNumberOfOpenDeals: '3' }, { bot: 2, perPair: {} }, undefined)).toEqual([]);
    expect(blockingLimits({ maxNumberOfOpenDeals: '' }, { bot: 50, perPair: {} }, undefined)).toEqual([]);
  });
  test('multi-pair, per-pair hit only: only the per-pair row', () => {
    expect(
      blockingLimits(
        { useMulti: true, maxNumberOfOpenDeals: '5', maxDealsPerPair: '1' },
        { bot: 2, perPair: { BTCUSDT: 1 } },
        'BTCUSDT'
      )
    ).toEqual([{ kind: 'pair', count: 1, saved: 1, min: 2, symbol: 'BTCUSDT' }]);
  });
  test('multi-pair, both hit: both rows', () => {
    expect(
      blockingLimits(
        { useMulti: true, maxNumberOfOpenDeals: '2', maxDealsPerPair: '1' },
        { bot: 2, perPair: { BTCUSDT: 1, ETHUSDT: 1 } },
        'ETHUSDT'
      ).map((l) => l.kind)
    ).toEqual(['bot', 'pair']);
  });
  test('per-pair is ignored for single-pair, single-position and the over/under split', () => {
    const counts = { bot: 1, perPair: { BTCUSDT: 1 } };
    expect(blockingLimits({ maxDealsPerPair: '1' }, counts, 'BTCUSDT')).toEqual([]);
    expect(
      blockingLimits({ useMulti: true, singlePosition: true, maxDealsPerPair: '1' }, counts, 'BTCUSDT')
    ).toEqual([]);
    expect(
      blockingLimits(
        {
          useMulti: true,
          maxDealsPerPair: '1',
          useDynamicPriceFilter: true,
          dynamicPriceFilterDirection: DynamicPriceFilterDirectionEnum.overAndUnder,
          useSeparateMaxDealsOverAndUnderPerSymbol: true,
        },
        counts,
        'BTCUSDT'
      )
    ).toEqual([]);
  });
});

describe('quick buttons and validation (spec 179 §2)', () => {
  test('+1/+2/+5 on the saved value', () => {
    expect(quickRaiseValues(10)).toEqual([11, 12, 15]);
  });
  test('a value below the unblocking one, or a fraction, cannot be confirmed', () => {
    const limits = [{ kind: 'bot' as const, count: 3, saved: 3, min: 4 }];
    expect(raiseValuesValid(limits, { bot: 3 })).toBe(false);
    expect(raiseValuesValid(limits, { bot: 4.5 })).toBe(false);
    expect(raiseValuesValid(limits, {})).toBe(false);
    expect(raiseValuesValid(limits, { bot: 4 })).toBe(true);
  });
});

describe('resolveRaise (spec 179 §2: per-pair never above bot-wide)', () => {
  test('bot-wide only', () => {
    expect(resolveRaise({ maxNumberOfOpenDeals: '3' }, { bot: 4 })).toEqual({
      maxNumberOfOpenDeals: '4',
      botRaisedForPair: false,
    });
  });
  test('per-pair above the saved bot-wide raises bot-wide with it', () => {
    expect(resolveRaise({ maxNumberOfOpenDeals: '3' }, { pair: 5 })).toEqual({
      maxDealsPerPair: '5',
      maxNumberOfOpenDeals: '5',
      botRaisedForPair: true,
    });
  });
  test('per-pair within an unlimited bot-wide leaves it alone', () => {
    expect(resolveRaise({ maxNumberOfOpenDeals: '' }, { pair: 5 })).toEqual({
      maxDealsPerPair: '5',
      botRaisedForPair: false,
    });
  });
  test('both typed: bot-wide lifted to per-pair when lower', () => {
    expect(resolveRaise({ maxNumberOfOpenDeals: '2' }, { bot: 3, pair: 4 })).toEqual({
      maxDealsPerPair: '4',
      maxNumberOfOpenDeals: '4',
      botRaisedForPair: false,
    });
  });
});

describe('raiseCreditsImpact (spec 179 §2, shared calculateCost)', () => {
  const base = { type: undefined, indicators: [], dcaCondition: undefined, affiliate: false };
  test('DCA 3 → 4 costs nothing extra', () => {
    expect(
      raiseCreditsImpact({ ...base, botType: BotTypesEnum.dca, pairs: 1, oldDeals: '3', newDeals: '4' })
    ).toEqual({ before: 50, after: 50, delta: 0 });
  });
  test('DCA 10 → 12 costs 2 more', () => {
    expect(
      raiseCreditsImpact({ ...base, botType: BotTypesEnum.dca, pairs: 1, oldDeals: '10', newDeals: '12' })
    ).toEqual({ before: 50, after: 52, delta: 2 });
  });
  test('multi-pair Combo adding a parallel coin costs 200', () => {
    expect(
      raiseCreditsImpact({ ...base, botType: BotTypesEnum.combo, pairs: 5, oldDeals: '2', newDeals: '3' })
    ).toEqual({ before: 400, after: 600, delta: 200 });
  });
  test('affiliate exchange is free', () => {
    expect(
      raiseCreditsImpact({ ...base, affiliate: true, botType: BotTypesEnum.combo, pairs: 5, oldDeals: '2', newDeals: '3' }).delta
    ).toBe(0);
  });
});

describe('asapExtraDeals (spec 179 §2)', () => {
  test('single pair: new limit − open − 1', () => {
    expect(
      asapExtraDeals({ botLimit: 8, pairLimit: null, counts: { bot: 3, perPair: {} }, pairs: ['BTCUSDT'], symbol: 'BTCUSDT', useMulti: false })
    ).toBe(4);
    expect(
      asapExtraDeals({ botLimit: 4, pairLimit: null, counts: { bot: 3, perPair: {} }, pairs: ['BTCUSDT'], symbol: 'BTCUSDT', useMulti: false })
    ).toBe(0);
  });
  test('multi-pair: capped by the free per-pair slots after the manual deal', () => {
    // 3 pairs, per-pair 1→2, each pair holds 1; manual deal fills BTC's 2nd slot.
    expect(
      asapExtraDeals({
        botLimit: 10,
        pairLimit: 2,
        counts: { bot: 3, perPair: { BTC: 1, ETH: 1, SOL: 1 } },
        pairs: ['BTC', 'ETH', 'SOL'],
        symbol: 'BTC',
        useMulti: true,
      })
    ).toBe(2);
  });
  test('no limit left: null', () => {
    expect(
      asapExtraDeals({ botLimit: null, pairLimit: null, counts: { bot: 3, perPair: {} }, pairs: ['A', 'B'], symbol: 'A', useMulti: true })
    ).toBeNull();
  });
});
