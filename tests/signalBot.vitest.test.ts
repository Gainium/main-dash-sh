import { describe, expect, it } from 'vitest';

import {
  SIGNAL_SECRET_PLACEHOLDER,
  buildManualActionMessage,
  buildManualTestPayload,
  buildStrategyAlertMessage,
  buildStrategyTestPayload,
  visibleManualActions,
} from '@/features/bots/bot-types/signal/signalAlertTemplates';
import {
  formatLag,
  isLagOverLimit,
  outcomeTextClass,
  prettyPayload,
} from '@/features/bots/bot-types/signal/signalLogFormat';
import {
  createDefaultSignalForm,
  defaultProfitCurrency,
  formFromSignalBot,
  parseMaxOpenDeals,
  toChangeSignalBotInput,
  toCreateSignalBotInput,
  validateSignalForm,
  entryStartOrderType,
  cleanVars,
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
    const text = buildStrategyAlertMessage('uuid-1', 'sec-ret');
    const msg = JSON.parse(text);
    // The secret sits right after the uuid.
    expect(Object.keys(msg).slice(0, 3)).toEqual(['uuid', 'secret', 'action']);
    expect(msg).toEqual({
      uuid: 'uuid-1',
      secret: 'sec-ret',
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

  it('shows a placeholder where the secret is not available', () => {
    expect(JSON.parse(buildStrategyAlertMessage('u')).secret).toBe(
      SIGNAL_SECRET_PLACEHOLDER
    );
    expect(
      JSON.parse(buildManualActionMessage('u', WebhookActionEnum.enterLong))
        .secret
    ).toBe(SIGNAL_SECRET_PLACEHOLDER);
  });

  it('builds a manual action payload', () => {
    expect(
      JSON.parse(
        buildManualActionMessage(
          'u',
          WebhookActionEnum.exitShort,
          'BTCUSDT',
          'sec'
        )
      )
    ).toEqual({
      uuid: 'u',
      secret: 'sec',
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
    // What a Signal Bot did before its executions were settable.
    expect(spot.entryExecution).toEqual({ mode: 'market' });
    expect(spot.tpExecution).toEqual({ mode: 'limit', timeoutSec: 0 });
    expect(spot.slExecution).toEqual({ mode: 'market' });
    expect(spot.closeExecution).toEqual({ mode: 'market' });
    expect(spot.marginType).toBe(BotMarginTypeEnum.isolated);
  });

  it('flags missing exchange and size (pairs are optional filters)', () => {
    const errors = validateSignalForm(createDefaultSignalForm(), false);
    // The quote currency is required too: one per bot (spec 347).
    expect(Object.keys(errors).sort()).toEqual(
      ['baseOrderSize', 'exchangeUUID', 'quoteFilter'].sort()
    );
    expect(
      validateSignalForm(
        { ...createDefaultSignalForm(), quoteFilter: ['USDT', 'USDC'] },
        false
      ).quoteFilter
    ).toBe('Pick the quote currency');
  });

  it('max open deals is required: a whole number of 1 or more, default 1', () => {
    const base = {
      ...createDefaultSignalForm(false),
      exchangeUUID: 'ex',
      exchange: 'binance',
      baseOrderSize: '10',
      quoteFilter: ['USDT'],
    };
    expect(base.maxNumberOfOpenDeals).toBe('1');
    expect(validateSignalForm(base, false)).toEqual({});
    for (const bad of ['', ' ', '0', '-1', '1.5', 'abc', '2e1']) {
      expect(
        validateSignalForm({ ...base, maxNumberOfOpenDeals: bad }, false)
          .maxNumberOfOpenDeals
      ).toBe('Use a whole number of 1 or more');
    }
    expect(parseMaxOpenDeals(' 3 ')).toBe(3);
    expect(parseMaxOpenDeals('0')).toBeNull();
    expect(
      toCreateSignalBotInput({ ...base, maxNumberOfOpenDeals: '4' }, false)
        .settings.maxNumberOfOpenDeals
    ).toBe('4');
  });

  it('maps the pair filters and never sends pairs', () => {
    const form = {
      ...createDefaultSignalForm(false),
      exchangeUUID: 'ex',
      exchange: 'binance',
      baseOrderSize: '10',
      quoteFilter: ['USDT'],
      allowPairs: ['BTCUSDT'],
      blockPairs: ['DOGEUSDT'],
    };
    const create = toCreateSignalBotInput(form, false);
    expect(create).not.toHaveProperty('pair');
    expect(create.signalSettings).toMatchObject({
      quoteFilter: ['USDT'],
      allowPairs: ['BTCUSDT'],
      blockPairs: ['DOGEUSDT'],
    });
    expect(create.name).toBe('Signal BTCUSDT');
    // Empty lists are sent as [] so a save clears them.
    const cleared = toChangeSignalBotInput(
      'id',
      { ...form, quoteFilter: [], allowPairs: [], blockPairs: [] },
      false
    );
    expect(cleared).not.toHaveProperty('pair');
    expect(cleared.signalSettings).toMatchObject({
      quoteFilter: [],
      allowPairs: [],
      blockPairs: [],
    });
    expect(cleared.name).toBe('Signal bot');
    expect(
      validateSignalForm({ ...form, blockPairs: ['BTCUSDT'] }, false)
        .blockPairs
    ).toBeDefined();
  });

  it('maps the form to createSignalBot input (spot: no leverage)', () => {
    const form = {
      ...createDefaultSignalForm(false),
      exchangeUUID: 'ex-1',
      exchange: 'binance',
      quoteFilter: ['USDT'],
      baseOrderSize: '50',
      useTp: true,
      tpPerc: '2',
      maxSignalAgeSec: '0',
    };
    expect(validateSignalForm(form, false)).toEqual({});
    const input = toCreateSignalBotInput(form, false);
    expect(input).toEqual({
      name: 'Signal USDT',
      exchange: 'binance',
      exchangeUUID: 'ex-1',
      vars: null,
      settings: {
        baseOrderSize: '50',
        orderSizeType: OrderSizeTypeEnum.quote,
        startOrderType: OrderTypeEnum.market,
        entryExecution: { mode: 'market' },
        tpExecution: { mode: 'limit', timeoutSec: 0 },
        slExecution: { mode: 'market' },
        futures: false,
        useTp: true,
        tpPerc: '2',
        useSl: false,
        maxNumberOfOpenDeals: '1',
        profitCurrency: 'quote',
      },
      signalSettings: {
        allowShort: false,
        openOnReconcile: false,
        reverseOnOpposite: true,
        maxSignalAgeSec: 0,
        sizeFromSignal: false,
        quoteFilter: ['USDT'],
        allowPairs: [],
        blockPairs: [],
        closeExecution: { mode: 'market' },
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
        // A bot saved before pairs came from signals: its pairs come back as
        // its allow list.
        pairsFromSignal: false,
        allowPairs: ['BTCUSDT'],
        quoteFilter: ['USDT'],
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
      quoteFilter: ['USDT'],
      allowPairs: ['BTCUSDT'],
      blockPairs: [],
      closeExecution: { mode: 'market' },
    });
    expect(input).not.toHaveProperty('pair');
    // Saved before the execution blocks: a LIMIT entry re-priced every 10 s
    // (a chasing limit with no cap), the take profit resting as a limit.
    expect(form.entryExecution).toMatchObject({
      mode: 'chase',
      repriceSec: 10,
      maxChasePerc: 0,
      timeoutSec: 0,
    });
    expect(input.settings.startOrderType).toBe(OrderTypeEnum.limit);
    expect(form.tpExecution).toMatchObject({ mode: 'limit', timeoutSec: 0 });
  });

  it('keeps the global-variable bindings and caps max open deals at 200', () => {
    const vars = {
      list: ['v1'],
      paths: [{ path: 'maxNumberOfOpenDeals' as const, variable: 'v1' }],
    };
    const form = {
      ...createDefaultSignalForm(false),
      exchangeUUID: 'ex',
      exchange: 'binance',
      baseOrderSize: '10',
      quoteFilter: ['USDT'],
      vars,
    };
    expect(toCreateSignalBotInput(form, false).vars).toEqual(vars);
    expect(toChangeSignalBotInput('id', form, false).vars).toEqual(vars);
    expect(cleanVars({ list: ['x'], paths: [] })).toBeNull();
    expect(
      validateSignalForm({ ...form, maxNumberOfOpenDeals: '201' }, false)
        .maxNumberOfOpenDeals
    ).toBe('Use 200 or less');
    expect(
      validateSignalForm({ ...form, maxNumberOfOpenDeals: '200' }, false)
    ).toEqual({});
    const bot: SignalBot = {
      _id: 'c3',
      status: 'open',
      bots: [
        {
          _id: 'l',
          vars: { list: ['v1'], paths: [{ path: 'tpPerc', variable: 'v1' }] },
          settings: { strategy: StrategyEnum.long, baseOrderSize: '10' },
        },
      ],
    };
    expect(formFromSignalBot(bot).vars).toEqual({
      list: ['v1'],
      paths: [{ path: 'tpPerc', variable: 'v1' }],
    });
  });

  it('the form menu offers Reset to defaults, not Import / Export, for a Signal Bot', async () => {
    const { buildSurfaceItems } = await import('@/features/bots/actions/botActions');
    const { toBotRef } = await import('@/features/bots/actions/botRef');
    const ctx = { readOnly: false, viewOnly: false, starred: false, pending: {}, form: { mode: 'create' as const } };
    const signal = toBotRef({ _id: '', status: '', kind: 'signal', bots: [] }, 'hedgeDca');
    expect(buildSurfaceItems('form', signal, ctx).map((i) => i.id)).toEqual(['resetDefaults']);
    const hedge = toBotRef({ _id: '', status: '', bots: [] }, 'hedgeDca');
    expect(buildSurfaceItems('form', hedge, ctx).map((i) => i.id)).toContain('importExport');
  });

  it('reads and writes the execution blocks (spec 242)', () => {
    const chase = { mode: 'chase' as const, repriceSec: 15, maxChasePerc: 1, timeoutSec: 60 };
    const bot: SignalBot = {
      _id: 'c2',
      status: 'open',
      kind: 'signal',
      signalSettings: {
        allowShort: true,
        openOnReconcile: false,
        reverseOnOpposite: true,
        maxSignalAgeSec: 120,
        sizeFromSignal: false,
        closeExecution: { ...chase, __typename: 'OrderExecution', slices: null } as never,
      },
      bots: [
        {
          _id: 'l',
          exchange: 'binanceUsdm',
          exchangeUUID: 'ex',
          settings: {
            strategy: StrategyEnum.long,
            baseOrderSize: '10',
            futures: true,
            marginType: BotMarginTypeEnum.inherit,
            entryExecution: { mode: 'limit', timeoutSec: 30 },
            tpExecution: { mode: 'market' },
            slExecution: chase,
          },
        },
      ],
    };
    const form = formFromSignalBot(bot);
    expect(form.entryExecution).toEqual({ mode: 'limit', timeoutSec: 30 });
    expect(form.tpExecution).toEqual({ mode: 'market' });
    expect(form.slExecution).toEqual(chase);
    expect(form.closeExecution).toEqual(chase);
    // The bot form's margin types: "keep the exchange's" opens as isolated.
    expect(form.marginType).toBe(BotMarginTypeEnum.isolated);
    const input = toChangeSignalBotInput('c2', form, true);
    expect(input.settings).toMatchObject({
      startOrderType: OrderTypeEnum.limit,
      entryExecution: { mode: 'limit', timeoutSec: 30 },
      tpExecution: { mode: 'market' },
      slExecution: chase,
    });
    expect(input.signalSettings.closeExecution).toEqual(chase);
    expect(
      entryStartOrderType({ mode: 'split', sliceMode: 'market' })
    ).toBe(OrderTypeEnum.market);
  });

  it('marks a COIN-M futures bot as futures + coinm', () => {
    const form = {
      ...createDefaultSignalForm(true),
      exchangeUUID: 'ex-3',
      exchange: 'binanceCoinm',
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
      secret: 's3',
      symbol: 'BTCUSDT',
      exchange: 'binance',
      price: 97000.5,
      now,
    });
    expect(payload).toEqual({
      uuid: 'u',
      secret: 's3',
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
        secret: 's3',
        symbol: 'ETHUSDT',
        now,
      })
    ).toEqual({
      uuid: 'u',
      secret: 's3',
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

  it('outcome colours', () => {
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

  it('leverage is checked on futures only', () => {
    const form = { ...createDefaultSignalForm(true), leverage: '' };
    expect(validateSignalForm(form, true).leverage).toBeDefined();
    expect(validateSignalForm(form, false).leverage).toBeUndefined();
  });
});

describe('Signal Bot credits', () => {
  it('costs 10 credits per max open deal, whatever the pairs', async () => {
    const { calculateCost, signalBotCost } = await import(
      '@/utils/bots/credits'
    );
    const { BotTypesEnum, DCATypeEnum } = await import('@/types');
    const cost = (deals: number, affiliate = false, pairs = 1) =>
      calculateCost({
        botType: BotTypesEnum.hedgeDca,
        type: DCATypeEnum.signal,
        pairs,
        indicators: 3,
        deals,
        affiliate,
      }).total;
    expect(cost(1)).toBe(10);
    expect(cost(3, false, 50)).toBe(30);
    expect(cost(0)).toBe(10);
    expect(cost(5, true)).toBe(0);
    expect(signalBotCost(2.7)).toBe(20);
  });
});
