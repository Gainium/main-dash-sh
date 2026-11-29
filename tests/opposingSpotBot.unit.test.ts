import { test, expect } from '@playwright/test';

import {
  opposingSpotBotWarning,
  opposingSpotBotWarnings,
  opposingSpotPairs,
  type OpposingSpotListBot,
} from '@/utils/bots/opposingSpotBot';
import { StrategyEnum } from '@/types';

/**
 * Two spot bots trading opposite directions on the same pair of one exchange
 * account share one wallet balance. The bot form warns at save with the
 * backend's exact wording; the warning never blocks.
 */

const ACC = 'acc-1';

const longBot: OpposingSpotListBot = {
  _id: 'long-1',
  status: 'open',
  exchangeUUID: ACC,
  dealsInBot: { active: 0 },
  settings: { name: 'Daytrader', pair: ['XRP-USDC'], strategy: 'LONG' },
};
// Stopped, but still holds an open deal on the pair.
const shortBot: OpposingSpotListBot = {
  _id: 'short-1',
  status: 'closed',
  exchangeUUID: ACC,
  dealsInBot: { active: 1 },
  settings: { name: 'Daytrader Short', pair: ['XRP-USDC'], strategy: 'SHORT' },
};
const bots = [longBot, shortBot];

const warn = (
  over: Partial<Parameters<typeof opposingSpotBotWarnings>[0]>,
  list = bots,
) =>
  opposingSpotBotWarnings({
    botId: null,
    exchangeUUID: ACC,
    pairs: ['XRP-USDC'],
    strategy: 'LONG',
    bots: list,
    ...over,
  });

test('editing the LONG names the stopped SHORT that holds an open deal', () => {
  const out = warn({ botId: 'long-1' });
  expect(out).toEqual([
    {
      symbol: 'XRP-USDC',
      message:
        'XRP-USDC: a SHORT spot bot on this exchange account trades the same pair: "Daytrader Short" (open deal). Both bots buy and sell the same coins from one wallet balance, so either bot may be unable to close its deal in full. This bot keeps running; run opposite directions on separate accounts or sub-accounts to avoid it.',
    },
  ]);
});

test('editing the SHORT names the running LONG', () => {
  const out = warn({ botId: 'short-1', strategy: 'SHORT' });
  expect(out.map((w) => w.symbol)).toEqual(['XRP-USDC']);
  expect(out[0].message).toContain('a LONG spot bot');
  expect(out[0].message).toContain(': "Daytrader". Both');
});

test('a new bot (no id) is checked against every opposite bot', () => {
  expect(warn({})).toHaveLength(1);
});

test('the bot being edited is excluded', () => {
  expect(warn({ botId: 'short-1', strategy: 'SHORT' }, [shortBot])).toEqual([]);
});

test('same direction, another account, deleted, or other pair: no warning', () => {
  expect(warn({}, [{ ...shortBot, settings: { ...shortBot.settings, strategy: 'LONG' } }])).toEqual([]);
  expect(warn({}, [{ ...shortBot, exchangeUUID: 'acc-2' }])).toEqual([]);
  expect(warn({}, [{ ...shortBot, isDeleted: true }])).toEqual([]);
  expect(warn({ pairs: ['BTC-USDC'] })).toEqual([]);
});

test('a stopped bot with no open deals does not warn', () => {
  expect(warn({}, [{ ...shortBot, dealsInBot: { active: 0 } }])).toEqual([]);
});

test('missing account, pairs or strategy: no warning', () => {
  expect(warn({ exchangeUUID: '' })).toEqual([]);
  expect(warn({ pairs: [] })).toEqual([]);
  expect(warn({ strategy: undefined })).toEqual([]);
});

test('a stopped multi-pair bot holding deals warns on its overlapping pairs, unlabelled', () => {
  const multi: OpposingSpotListBot = {
    ...shortBot,
    settings: { ...shortBot.settings, pair: ['XRP-USDC', 'ETH-USDC'] },
  };
  const out = warn({ pairs: ['ETH-USDC', 'SOL-USDC'] }, [multi]);
  expect(out.map((w) => w.symbol)).toEqual(['ETH-USDC']);
  expect(out[0].message).toContain(': "Daytrader Short". Both');
});

test('ported pair rule and wording match the backend', () => {
  const pairs = opposingSpotPairs(
    ['A', 'B', 'A'],
    [
      { botId: '1', name: 'x', pairs: ['A'], running: true },
      { botId: '2', pairs: ['B'], running: false },
    ],
    [{ botId: '2', symbol: 'B' }],
  );
  expect(pairs).toEqual([
    { symbol: 'A', bots: [{ name: 'x', openDeal: false }] },
    { symbol: 'B', bots: [{ name: undefined, openDeal: true }] },
  ]);
  expect(
    opposingSpotBotWarning({ symbol: 'B', strategy: StrategyEnum.short, bots: pairs[1].bots }),
  ).toContain('B: a LONG spot bot on this exchange account trades the same pair: another bot (open deal).');
});
