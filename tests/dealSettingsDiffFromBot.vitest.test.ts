/**
 * Runner note: Vitest. Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/dealSettingsDiffFromBot.vitest.test.ts`.
 *
 * The deal edit drawer offers "Reset to Global Settings" when a deal's
 * settings differ from its bot's, including deals nobody edited whose bot
 * changed after they opened.
 */
import { describe, expect, it } from 'vitest';
import { dealSettingsDiffFromBot } from '@/components/deals/dealSettingsDiffFromBot';

const bot = {
  __typename: 'DCABotSettings',
  useSl: true,
  slPerc: '-5',
  moveSL: true,
  moveSLTrigger: '1.6',
  moveSLValue: '1.5',
  useTp: true,
  tpPerc: '2',
  useDca: true,
  ordersCount: 5,
  useSmartOrders: false,
  activeOrdersCount: 3,
  multiTp: [{ uuid: 'a', target: '2', amount: '100', _id: 'x' }],
  useMultiTp: false,
};

describe('dealSettingsDiffFromBot', () => {
  it('finds nothing when the deal matches the bot', () => {
    const deal = {
      ...bot,
      __typename: 'DCADealSettings',
      avgPrice: '123',
      changed: false,
      ordersCount: '5',
      multiTp: [{ uuid: 'a', target: '2', amount: '100', _id: 'y' }],
    };
    expect(dealSettingsDiffFromBot(deal, bot)).toEqual([]);
  });

  it('finds a Move SL change made on the bot after the deal opened', () => {
    const deal = { ...bot, moveSLTrigger: '1.1', moveSLValue: '1' };
    expect(dealSettingsDiffFromBot(deal, bot)).toEqual([
      'moveSLTrigger',
      'moveSLValue',
    ]);
  });

  it('ignores sub-settings of a feature that is off on both', () => {
    const deal = { ...bot, useSmartOrders: false, activeOrdersCount: 7 };
    expect(dealSettingsDiffFromBot(deal, bot)).toEqual([]);
  });

  it('ignores keys the bot does not carry, except the DCA levels cap', () => {
    const deal = { ...bot, orderSizePercQty: 12, dcaLevelsCap: 2 };
    expect(dealSettingsDiffFromBot(deal, bot)).toEqual(['dcaLevelsCap']);
  });

  it('treats fields the deal never stored (null over GraphQL) as following the bot', () => {
    const withExtras = {
      ...bot,
      closeDealType: 'closeByMarket',
      pairPrioritization: 'alphabetical',
    };
    const deal = { ...bot, closeDealType: null, pairPrioritization: null };
    expect(dealSettingsDiffFromBot(deal, withExtras)).toEqual([]);
  });

  it('ignores the prices a Risk:Reward deal computed at open', () => {
    const rrBot = { ...bot, useRiskReward: true, fixedSlPrice: '', fixedTpPrice: '' };
    const deal = { ...bot, fixedSlPrice: '43617', fixedTpPrice: '50503.8' };
    expect(dealSettingsDiffFromBot(deal, rrBot)).toEqual([]);
    expect(dealSettingsDiffFromBot(deal, { ...rrBot, useRiskReward: false })).toEqual([
      'fixedSlPrice',
      'fixedTpPrice',
    ]);
  });

  it('returns nothing without a bot', () => {
    expect(dealSettingsDiffFromBot({ ...bot }, undefined)).toEqual([]);
  });
});
