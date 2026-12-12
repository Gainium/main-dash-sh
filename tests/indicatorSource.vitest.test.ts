/**
 * Runner note: run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/indicatorSource.vitest.test.ts`.
 *
 * Indicator data source: where a condition may read another pair, and the
 * single stored form of "no source".
 */
import { describe, expect, it } from 'vitest';

import {
  CloseConditionEnum,
  DCAConditionEnum,
  ExchangeEnum,
  IndicatorAction,
  IndicatorEnum,
  IndicatorSection,
  ScaleDcaTypeEnum,
} from '@/types';
import {
  indicatorDataExchange,
  indicatorSourceAllowed,
  normalizeIndicatorSource,
} from '@/utils/indicators/indicatorSource';

const off = {};
const scaleAr = {
  useDca: true,
  dcaCondition: DCAConditionEnum.percentage,
  scaleDcaType: ScaleDcaTypeEnum.atr,
};
const tpAr = { useTp: true, dealCloseCondition: CloseConditionEnum.dynamicAr };
const slAr = { useSl: true, dealCloseConditionSL: CloseConditionEnum.dynamicAr };
const rsi = (indicatorAction: IndicatorAction, section?: IndicatorSection) => ({
  type: IndicatorEnum.rsi,
  indicatorAction,
  section,
});

describe('indicatorSourceAllowed', () => {
  it('allows signal conditions', () => {
    for (const a of [
      IndicatorAction.startDeal,
      IndicatorAction.closeDeal,
      IndicatorAction.startDca,
      IndicatorAction.startBot,
      IndicatorAction.stopBot,
    ]) {
      expect(indicatorSourceAllowed(rsi(a), off)).toBe(true);
    }
  });
  it('refuses uses that turn the value into a price or distance', () => {
    expect(indicatorSourceAllowed(rsi(IndicatorAction.riskReward), off)).toBe(false);
    expect(
      indicatorSourceAllowed(rsi(IndicatorAction.startDca), scaleAr)
    ).toBe(false);
    expect(
      indicatorSourceAllowed(rsi(IndicatorAction.closeDeal, IndicatorSection.tp), tpAr)
    ).toBe(false);
    expect(
      indicatorSourceAllowed(rsi(IndicatorAction.closeDeal, IndicatorSection.sl), slAr)
    ).toBe(false);
    // tpAr does not touch the SL section, nor slAr the TP one.
    expect(
      indicatorSourceAllowed(rsi(IndicatorAction.closeDeal, IndicatorSection.sl), tpAr)
    ).toBe(true);
  });
  it('refuses types that read no candles', () => {
    for (const type of [IndicatorEnum.unpnl, IndicatorEnum.session]) {
      expect(
        indicatorSourceAllowed(
          { type, indicatorAction: IndicatorAction.startDeal, section: undefined },
          off
        )
      ).toBe(false);
    }
  });
});

describe('normalizeIndicatorSource', () => {
  const bot = { exchange: ExchangeEnum.paperBinance, symbols: ['XRPUSDT'] };
  it('stores the bot pair on the bot exchange as no source', () => {
    expect(normalizeIndicatorSource({ sourceSymbol: 'XRPUSDT' }, bot)).toBeNull();
    expect(
      normalizeIndicatorSource(
        { sourceSymbol: 'XRPUSDT', sourceExchange: ExchangeEnum.binance },
        bot
      )
    ).toBeNull();
    expect(normalizeIndicatorSource(null, bot)).toBeNull();
  });
  it('drops an exchange equal to the bot real exchange', () => {
    expect(
      normalizeIndicatorSource(
        { sourceSymbol: 'BTCUSDT', sourceExchange: ExchangeEnum.binance },
        bot
      )
    ).toEqual({ sourceSymbol: 'BTCUSDT' });
  });
  it('keeps another exchange', () => {
    expect(
      normalizeIndicatorSource(
        { sourceSymbol: 'XRPUSDT', sourceExchange: ExchangeEnum.bybit },
        bot
      )
    ).toEqual({ sourceSymbol: 'XRPUSDT', sourceExchange: ExchangeEnum.bybit });
  });
});

describe('indicatorDataExchange', () => {
  it('reads timeframes from the source exchange only when one is set', () => {
    expect(indicatorDataExchange({}, ExchangeEnum.bitget)).toBe(ExchangeEnum.bitget);
    expect(
      indicatorDataExchange(
        { sourceSymbol: 'BTCUSD', sourceExchange: ExchangeEnum.bybitCoinm },
        ExchangeEnum.bitget
      )
    ).toBe(ExchangeEnum.bybitCoinm);
  });
});
