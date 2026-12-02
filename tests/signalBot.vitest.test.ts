import { describe, expect, it } from 'vitest';

import {
  buildManualActionMessage,
  buildManualTestPayload,
  buildStrategyAlertMessage,
  buildStrategyTestPayload,
  visibleManualActions,
} from '@/features/bots/bot-types/signal/signalAlertTemplates';
import {
  formatAgo,
  formatLag,
  isLagOverLimit,
  outcomeTextClass,
  prettyPayload,
} from '@/features/bots/bot-types/signal/signalLogFormat';
import {
  createDefaultSignalForm,
  defaultProfitCurrency,
  formFromSignalBot,
  toChangeSignalBotInput,
  toCreateSignalBotInput,
  validateSignalForm,
} from '@/features/bots/bot-types/signal/form/signalFormModel';
import {
  BotMarginTypeEnum,
  OrderSizeTypeEnum,
  OrderTypeEnum,
  StrategyEnum,
} from '@/types';
import { WebhookActionEnum } from '@/types/webhook';
import type { SignalBot } from '@/types/signalBot';

describe('Signal Bot alert messages', () => {
  it('builds the strategy alert from TradingView placeholders only', () => {
    const msg = JSON.parse(buildStrategyAlertMessage('uuid-1'));
    expect(msg).toEqual({
      uuid: 'uuid-1',
      action: 'strategy',
      exchange: '{{exchange}}',
      symbol: '{{ticker}}',
      price: '{{close}}',
      signal_id: '{{strategy.order.id}}-{{timenow}}',
      timestamp: '{{timenow}}',
      strategy: {
        order_action: '{{strategy.order.action}}',
        prev_market_position: '{{strategy.prev_market_position}}',
        market_position: '{{strategy.market_position}}',
        prev_market_position_size: '{{strategy.prev_market_position_size}}',
        market_position_size: '{{strategy.market_position_size}}',
        order_contracts: '{{strategy.order.contracts}}',
      },
    });
  });

  it('uses `signal_id`, never the reserved `signalId`', () => {
    expect(buildStrategyAlertMessage('u')).not.toContain('signalId');
    expect(
      buildManualActionMessage('u', WebhookActionEnum.enterLong)
    ).not.toContain('signalId');
  });

  it('builds a manual action payload', () => {
    expect(
      JSON.parse(
        buildManualActionMessage('u', WebhookActionEnum.exitShort, 'BTCUSDT')
      )
    ).toEqual({
      uuid: 'u',
      action: 'exitShort',
      symbol: 'BTCUSDT',
      signal_id: '{{timenow}}',
    });
  });

  it('hides the short actions when shorting is off', () => {
    expect(visibleManualActions(false).map((a) => a.action)).toEqual([
      'enterLong',
      'exitLong',
    ]);
    expect(visibleManualActions(true)).toHaveLength(4);
  });
});

describe('Signal Bot form model', () => {
  it('defaults allowShort by market and keeps the spec defaults', () => {
    const spot = createDefaultSignalForm(false);
    const futures = createDefaultSignalForm(true);
    expect(spot.allowShort).toBe(false);
    expect(futures.allowShort).toBe(true);
    expect(spot.openOnReconcile).toBe(false);
    expect(spot.reverseOnOpposite).toBe(true);
    expect(spot.maxSignalAgeSec).toBe('120');
    expect(spot.startOrderType).toBe(OrderTypeEnum.market);
  });

  it('flags missing exchange, pairs and size', () => {
    const errors = validateSignalForm(createDefaultSignalForm(), false);
    expect(Object.keys(errors).sort()).toEqual(
      ['baseOrderSize', 'exchangeUUID', 'pairs'].sort()
    );
  });

  it('maps the form to createSignalBot input (spot: no leverage)', () => {
    const form = {
      ...createDefaultSignalForm(false),
      exchangeUUID: 'ex-1',
      exchange: 'binance',
      pairs: ['BTCUSDT', 'ETHUSDT'],
      baseOrderSize: '50',
      useTp: true,
      tpPerc: '2',
      maxSignalAgeSec: '0',
    };
    expect(validateSignalForm(form, false)).toEqual({});
    const input = toCreateSignalBotInput(form, false);
    expect(input).toEqual({
      name: 'Signal BTCUSDT +1',
      exchange: 'binance',
      exchangeUUID: 'ex-1',
      pair: ['BTCUSDT', 'ETHUSDT'],
      settings: {
        baseOrderSize: '50',
        orderSizeType: OrderSizeTypeEnum.quote,
        startOrderType: OrderTypeEnum.market,
        futures: false,
        useTp: true,
        tpPerc: '2',
        useSl: false,
        maxNumberOfOpenDeals: '',
        profitCurrency: 'quote',
      },
      signalSettings: {
        allowShort: false,
        openOnReconcile: false,
        reverseOnOpposite: true,
        maxSignalAgeSec: 0,
        sizeFromSignal: false,
      },
    });
  });

  it('round-trips a stored bot into the form and back', () => {
    const bot: SignalBot = {
      _id: 'c1',
      uuid: 'u1',
      status: 'open',
      kind: 'signal',
      signalSettings: {
        allowShort: true,
        openOnReconcile: true,
        reverseOnOpposite: false,
        maxSignalAgeSec: 30,
        sizeFromSignal: true,
      },
      bots: [
        {
          _id: 's',
          exchange: 'binanceUsdm',
          exchangeUUID: 'ex-2',
          settings: { strategy: StrategyEnum.short, name: 'short leg' },
        },
        {
          _id: 'l',
          exchange: 'binanceUsdm',
          exchangeUUID: 'ex-2',
          settings: {
            strategy: StrategyEnum.long,
            name: 'My signal',
            pair: ['BTCUSDT'],
            baseOrderSize: '10',
            orderSizeType: OrderSizeTypeEnum.percFree,
            startOrderType: OrderTypeEnum.limit,
            leverage: 5,
            marginType: BotMarginTypeEnum.isolated,
            useSl: true,
            // The server stores the SL below the entry, as a negative %.
            slPerc: '-3',
            maxNumberOfOpenDeals: '2',
            futures: true,
          },
        },
      ],
    };
    const form = formFromSignalBot(bot);
    expect(form.name).toBe('My signal');
    expect(form.exchangeUUID).toBe('ex-2');
    expect(form.leverage).toBe('5');
    expect(form.maxSignalAgeSec).toBe('30');
    expect(form.slPerc).toBe('3');
    expect(validateSignalForm(form, true)).toEqual({});
    const input = toChangeSignalBotInput('c1', form, true);
    expect(input.id).toBe('c1');
    expect(input).not.toHaveProperty('exchange');
    expect(input.settings).toMatchObject({
      futures: true,
      coinm: false,
      leverage: 5,
      marginType: BotMarginTypeEnum.isolated,
      useSl: true,
      slPerc: '3',
      maxNumberOfOpenDeals: '2',
    });
    expect(input.signalSettings).toEqual({
      allowShort: true,
      openOnReconcile: true,
      reverseOnOpposite: false,
      maxSignalAgeSec: 30,
      sizeFromSignal: true,
    });
  });

  it('marks a COIN-M futures bot as futures + coinm', () => {
    const form = {
      ...createDefaultSignalForm(true),
      exchangeUUID: 'ex-3',
      exchange: 'binanceCoinm',
      pairs: ['BTCUSD_PERP'],
      baseOrderSize: '1',
      leverage: '3',
    };
    const input = toCreateSignalBotInput(form, true);
    expect(input).not.toHaveProperty('paperContext');
    expect(input.settings).toMatchObject({
      futures: true,
      coinm: true,
      leverage: 3,
      // Profit lands in the margin asset on COIN-M, as in the DCA form.
      profitCurrency: 'base',
    });
  });

  it('sends the chosen profit currency on spot, the margin asset on USD-M', () => {
    const spot = {
      ...createDefaultSignalForm(false),
      exchange: 'binance',
      profitCurrency: 'base' as const,
    };
    expect(toCreateSignalBotInput(spot, false).settings.profitCurrency).toBe(
      'base'
    );
    const usdm = { ...spot, exchange: 'binanceUsdm' };
    expect(toCreateSignalBotInput(usdm, true).settings.profitCurrency).toBe(
      'quote'
    );
    expect(defaultProfitCurrency('binanceCoinm')).toBe('base');
    expect(defaultProfitCurrency('binance')).toBe('quote');
  });
});

describe('Signal Bot test signals', () => {
  const now = new Date('2026-12-02T10:00:00.000Z');

  it('fills the strategy template with a long-from-flat sample and test:true', () => {
    const payload = buildStrategyTestPayload({
      uuid: 'u',
      symbol: 'BTCUSDT',
      exchange: 'binance',
      price: 97000.5,
      now,
    });
    expect(payload).toEqual({
      uuid: 'u',
      action: 'strategy',
      exchange: 'BINANCE',
      symbol: 'BTCUSDT',
      price: '97000.5',
      signal_id: `test-${now.getTime()}`,
      timestamp: '2026-12-02T10:00:00.000Z',
      strategy: {
        order_action: 'buy',
        prev_market_position: 'flat',
        market_position: 'long',
        prev_market_position_size: '0',
        market_position_size: '1',
        order_contracts: '1',
      },
      test: true,
    });
    expect(JSON.stringify(payload)).not.toContain('{{');
  });

  it('omits an unknown price and builds manual test payloads', () => {
    expect(
      buildStrategyTestPayload({ uuid: 'u', symbol: 'ETHUSDT', now })
    ).not.toHaveProperty('price');
    expect(
      buildManualTestPayload(WebhookActionEnum.exitLong, {
        uuid: 'u',
        symbol: 'ETHUSDT',
        now,
      })
    ).toEqual({
      uuid: 'u',
      action: 'exitLong',
      symbol: 'ETHUSDT',
      signal_id: `test-${now.getTime()}`,
      timestamp: '2026-12-02T10:00:00.000Z',
      test: true,
    });
  });
});

describe('Signal log formatting', () => {
  it('formats lag and flags it over the max signal age', () => {
    expect(formatLag(4200)).toBe('4.2 s');
    expect(formatLag(850)).toBe('850 ms');
    expect(formatLag(186_000)).toBe('3.1 min');
    expect(formatLag(null)).toBe('');
    expect(isLagOverLimit(121_000, 120)).toBe(true);
    expect(isLagOverLimit(119_000, 120)).toBe(false);
    expect(isLagOverLimit(999_000, 0)).toBe(false);
  });

  it('formats "ago" and outcome colours', () => {
    const now = Date.parse('2026-12-02T10:00:00Z');
    expect(formatAgo(now - 120_000, now)).toBe('2m ago');
    expect(formatAgo(now - 10_000, now)).toBe('just now');
    expect(formatAgo('2026-12-02T07:00:00Z', now)).toBe('3h ago');
    expect(formatAgo(null, now)).toBe('');
    expect(outcomeTextClass('executed')).toBe('text-profit');
    expect(outcomeTextClass('refused')).toBe('text-loss');
  });

  it('pretty-prints JSON payloads and keeps cut ones as is', () => {
    expect(prettyPayload('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyPayload('{"a":1, "b": "…')).toBe('{"a":1, "b": "…');
  });
});

describe('Signal Bot list sums', () => {
  it('open deals and profit come from both legs', async () => {
    const { signalBotOpenDeals, signalBotProfitUsd } = await import(
      '@/features/bots/bot-types/signal/signalBotStatus'
    );
    const bot = {
      dealsInBot: undefined,
      profit: { totalUsd: 0 },
      bots: [
        { _id: 'l', dealsInBot: { active: 1 }, profit: { totalUsd: -1.5 } },
        { _id: 's', dealsInBot: { active: 2 }, profit: { totalUsd: 0.25 } },
      ],
    };
    expect(signalBotOpenDeals(bot)).toBe(3);
    expect(signalBotProfitUsd(bot)).toBeCloseTo(-1.25);
  });

  it('leverage is only checked when the bot sets the margin type', () => {
    const form = { ...createDefaultSignalForm(true), leverage: '' };
    expect(validateSignalForm(form, true).leverage).toBeUndefined();
    expect(
      validateSignalForm(
        { ...form, marginType: BotMarginTypeEnum.cross },
        true
      ).leverage
    ).toBeDefined();
  });
});
