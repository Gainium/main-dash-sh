/**
 * Runner note: run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/dcaPreviewAlignedLotSize.vitest.test.ts
 *
 * A DCA / combo preview must not round a size that is already a whole number
 * of lot steps up by one more step. A float remainder of an exact multiple
 * reads as almost a whole step (`20.31 % 0.01` is `0.00999…`), so the
 * "round up to the next step" branch fired and turned 20.31 into 20.32,
 * while the bot sizes the same order with an exact decimal modulo and
 * keeps 20.31.
 */
import { describe, expect, it } from 'vitest';

import {
  BotTypesEnum,
  CloseConditionEnum,
  DCAConditionEnum,
  DCAOrderTypeEnum,
  OrderSizeTypeEnum,
  ScaleDcaTypeEnum,
  StrategyEnum,
  type DCABotSettings,
  type Symbols,
} from '@/types';
import {
  createComboOrders,
  createDCAOrders,
  defaultContext,
} from '@/utils/bots/dca/example-orders-core';

const symbol = {
  pair: 'XYZ-USDT',
  baseAsset: { name: 'XYZ', minAmount: 0.01, maxAmount: 1e9, step: 0.01 },
  quoteAsset: { name: 'USDT', minAmount: 0, maxAmount: 1e9, step: 0.01 },
  priceAssetPrecision: 4,
} as unknown as Symbols;

const base = {
  strategy: StrategyEnum.long,
  futures: false,
  coinm: false,
  leverage: 1,
  orderSizeType: OrderSizeTypeEnum.base,
  baseOrderSize: '20.31',
  orderSize: '20.31',
  ordersCount: '3',
  activeOrdersCount: '3',
  step: '1',
  baseStep: '1',
  stepScale: '1',
  volumeScale: '1',
  gridLevel: '2',
  baseGridLevels: '2',
  tpPerc: '1',
  slPerc: '-10',
  useTp: true,
  useSl: false,
  useDca: true,
  dcaCondition: DCAConditionEnum.percentage,
  scaleDcaType: ScaleDcaTypeEnum.percentage,
  dealCloseCondition: CloseConditionEnum.tp,
  dealCloseConditionSL: CloseConditionEnum.tp,
  indicators: [],
  indicatorGroups: [],
};

const ctx = (botType: BotTypesEnum, s: Record<string, unknown>) => ({
  ...defaultContext,
  botType,
  settings: { ...base, ...s } as unknown as DCABotSettings,
  symbol,
  usdPrice: 1,
  inputLatestPrice: 1,
  userFee: 0.001,
});

const sizes = (orders: { type: string; qty: number }[], type: string) =>
  orders.filter((o) => o.type === type).map((o) => o.qty);

describe('DCA preview keeps an aligned lot size', () => {
  it('DCA bot: base, TP and DCA orders stay at 20.31', async () => {
    const orders = await createDCAOrders(
      { all: true },
      ctx(BotTypesEnum.dca, {}),
    );
    expect(sizes(orders, DCAOrderTypeEnum.bo)).toEqual([20.31]);
    expect(sizes(orders, DCAOrderTypeEnum.tp)).toEqual([20.31]);
    expect(sizes(orders, DCAOrderTypeEnum.dca)).toEqual([20.31, 20.31, 20.31]);
  });

  // The TP / SL ladders round down after the step correction, which hides most
  // misreads but not all: 0.14 still came out as 0.15.
  it('DCA bot: a multi-TP target sized at an aligned 0.14 stays at 0.14', async () => {
    const orders = await createDCAOrders(
      { all: true },
      ctx(BotTypesEnum.dca, {
        baseOrderSize: '0.28',
        useMultiTp: true,
        multiTp: [
          { uuid: 'a', target: '1', amount: '50' },
          { uuid: 'b', target: '2', amount: '50' },
        ],
      }),
    );
    expect(sizes(orders, DCAOrderTypeEnum.tp)).toEqual([0.14, 0.14]);
  });

  it('DCA bot: a multi-SL target sized at an aligned 0.14 stays at 0.14', async () => {
    const orders = await createDCAOrders(
      { all: true },
      ctx(BotTypesEnum.dca, {
        baseOrderSize: '0.28',
        useSl: true,
        useMultiSl: true,
        multiSl: [
          { uuid: 'a', target: '-5', amount: '50' },
          { uuid: 'b', target: '-10', amount: '50' },
        ],
      }),
    );
    expect(sizes(orders, DCAOrderTypeEnum.sl)).toEqual([0.14, 0.14]);
  });

  it('combo bot: base and DCA orders stay at 20.31', async () => {
    const orders = await createComboOrders(
      { all: true },
      ctx(BotTypesEnum.combo, {}),
    );
    expect(sizes(orders, DCAOrderTypeEnum.bo)).toEqual([20.31]);
    expect(sizes(orders, DCAOrderTypeEnum.dca).every((q) => q === 20.31)).toBe(
      true,
    );
  });

  it('still rounds a genuinely off-grid size up to the next step', async () => {
    // 20.31 on a 0.15 lot step: the engine's exact modulo is 0.06, so 20.4.
    const coarse = {
      ...symbol,
      baseAsset: { ...symbol.baseAsset, step: 0.15 },
    } as unknown as Symbols;
    const orders = await createDCAOrders(
      { all: true },
      { ...ctx(BotTypesEnum.dca, {}), symbol: coarse },
    );
    expect(sizes(orders, DCAOrderTypeEnum.bo)).toEqual([20.4]);
    expect(sizes(orders, DCAOrderTypeEnum.dca)).toEqual([20.4, 20.4, 20.4]);
  });
});
