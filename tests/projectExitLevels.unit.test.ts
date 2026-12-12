import { expect, test } from '@playwright/test';

import {
  projectComboExitRoi,
  projectDcaExitLevels,
} from '@/utils/trades/projectExitLevels';

/**
 * A TP / SL the bot watches itself (no exchange order) is placed from the
 * deal's settings with the engine's rules.
 */
const close = (a: number | undefined, b: number) => expect(a).toBeCloseTo(b, 6);

test('long spot: TP and SL from the average, round-trip fee added', () => {
  const r = projectDcaExitLevels({
    settings: { useTp: true, tpPerc: '3', useSl: true, slPerc: '-5' },
    avgPrice: 100,
    currentPrice: 98,
    isLong: true,
    fee: 0.001,
  });
  close(r.tp, 100 * 1.03 * 1.002);
  close(r.sl, 100 * (1 - 0.05 + 0.002));
});

test('short futures: TP below without fee, SL above', () => {
  const r = projectDcaExitLevels({
    settings: {
      useTp: true,
      tpPerc: '2',
      useSl: true,
      slPerc: '-4',
      futures: true,
    },
    avgPrice: 200,
    currentPrice: 201,
    isLong: false,
    fee: 0.0005,
  });
  close(r.tp, 200 * 0.98);
  close(r.sl, 200 * (1 + 0.04 - 0.001));
});

test('fixed prices win; SL on the start price when asked', () => {
  const fixed = projectDcaExitLevels({
    settings: {
      useTp: true,
      tpPerc: '3',
      useFixedTPPrices: true,
      fixedTpPrice: '120',
      useSl: true,
      slPerc: '-5',
      useFixedSLPrices: true,
      fixedSlPrice: '80',
    },
    avgPrice: 100,
    currentPrice: 100,
    isLong: true,
    fee: 0.001,
  });
  expect(fixed).toEqual({ tp: 120, sl: 80 });
  const start = projectDcaExitLevels({
    settings: { useSl: true, slPerc: '-10', baseSlOn: 'start' },
    avgPrice: 90,
    initialPrice: 100,
    currentPrice: 95,
    isLong: true,
  });
  close(start.sl, 90);
});

test('several targets: the next one the price has not passed', () => {
  const r = projectDcaExitLevels({
    settings: {
      useTp: true,
      useMultiTp: true,
      multiTp: [{ target: '1' }, { target: '2' }, { target: '4' }],
      useSl: true,
      useMultiSl: true,
      multiSl: [{ target: '-2' }, { target: '-6' }],
    },
    avgPrice: 100,
    currentPrice: 101.5,
    isLong: true,
  });
  close(r.tp, 102);
  close(r.sl, 98);
});

test('left out: trailing stop, indicator / webhook close, off', () => {
  expect(
    projectDcaExitLevels({
      settings: {
        useTp: true,
        tpPerc: '3',
        dealCloseCondition: 'techInd',
        useSl: true,
        slPerc: '-5',
        trailingSl: true,
      },
      avgPrice: 100,
      currentPrice: 100,
      isLong: true,
    })
  ).toEqual({});
  expect(
    projectDcaExitLevels({
      settings: { useTp: false, tpPerc: '3' },
      avgPrice: 100,
      currentPrice: 100,
      isLong: true,
    })
  ).toEqual({});
});

test('combo: TP / SL are the P&L % the engine closes at', () => {
  expect(
    projectComboExitRoi({
      useTp: true,
      tpPerc: '3',
      useSl: true,
      slPerc: '-10',
    })
  ).toEqual({ tp: 3, sl: -10 });
});
