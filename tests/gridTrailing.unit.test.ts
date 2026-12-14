import { expect, test } from '@playwright/test';

import { gridChartLines } from '@/utils/bots/gridChartLines';
import {
  gridTrailingFieldErrors,
  gridTrailingSummary,
  gridTrailingTooltip,
} from '@/utils/bots/grid/trailing';

/** Main-app spec 430: grid trailing up / trailing down on the dashboard. */

const grid = { topPrice: 110, lowPrice: 100 };

test('no trailing, no rule and no chip', () => {
  expect(gridTrailingFieldErrors(grid)).toEqual({});
  expect(gridTrailingSummary({ settings: {} })).toBeNull();
});

test('trailing up limit must sit above the top and at or below a price TP', () => {
  expect(gridTrailingFieldErrors({ ...grid, trailingUp: true })).toEqual({});
  expect(
    gridTrailingFieldErrors({ ...grid, trailingUp: true, trailingUpLimit: 105 }).up
  ).toMatch(/above the top/);
  const tp = { ...grid, trailingUp: true, tpSl: true, tpSlCondition: 'priceReached', tpTopPrice: 140 };
  expect(gridTrailingFieldErrors(tp).up).toMatch(/take profit/);
  expect(gridTrailingFieldErrors({ ...tp, trailingUpLimit: 150 }).up).toMatch(/take profit/);
  expect(gridTrailingFieldErrors({ ...tp, trailingUpLimit: 140 })).toEqual({});
});

test('trailing down needs a floor below the low and above a price SL', () => {
  const d = { ...grid, trailingDown: true };
  expect(gridTrailingFieldErrors(d).down).toMatch(/lowest price/);
  expect(gridTrailingFieldErrors({ ...d, trailingDownLimit: 100 }).down).toMatch(/below the low/);
  expect(gridTrailingFieldErrors({ ...d, trailingDownLimit: 90 })).toEqual({});
  expect(
    gridTrailingFieldErrors({
      ...d,
      trailingDownLimit: 90,
      sl: true,
      slCondition: 'priceReached',
      slLowPrice: 95,
    }).down
  ).toMatch(/stop loss/);
});

test('chart draws the trailing limits only while trailing is on', () => {
  const kinds = (s: Record<string, unknown>) => gridChartLines({ settings: s }).map((l) => l.kind);
  expect(kinds({ ...grid, trailingUpLimit: 150, trailingDownLimit: 80 })).not.toContain('trailUp');
  const on = gridChartLines({
    settings: { ...grid, trailingUp: true, trailingUpLimit: 150, trailingDown: true, trailingDownLimit: 80 },
  });
  expect(on.find((l) => l.kind === 'trailUp')).toMatchObject({ name: 'TRAIL ↑', price: 150 });
  expect(on.find((l) => l.kind === 'trailDown')).toMatchObject({ name: 'TRAIL ↓', price: 80 });
  // trailing up without a limit draws no line
  expect(kinds({ ...grid, trailingUp: true })).not.toContain('trailUp');
});

test('chip summary and tooltip say how far it trailed and why it stopped', () => {
  const bot = {
    settings: { trailingUp: true, trailingDown: true },
    gridTrailing: {
      originLow: 100,
      originTop: 110,
      originLevels: 10,
      originBudget: 1000,
      levelQuote: 100,
      movesUp: 3,
      levelsAddedDown: 2,
      extraQuote: 200,
      stopped: { dir: 'down' as const, reason: 'balance' as const, at: 1 },
    },
  };
  expect(gridTrailingSummary(bot)).toMatchObject({ movesUp: 3, levelsAddedDown: 2 });
  const tip = gridTrailingTooltip(bot, 'USDT');
  expect(tip).toContain('moved up 3 times');
  expect(tip).toContain('2 levels added below the start with 200 USDT extra funds');
  expect(tip).toContain('paused: not enough free balance');
});
