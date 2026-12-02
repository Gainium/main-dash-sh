import { describe, expect, it } from 'vitest';

import { BOT_ROUTE_SPECS } from '@/features/bots/routes/botRoutes';
import {
  getBotActionDef,
  isBotActionVisible,
  type BotActionContext,
} from '@/features/bots/actions/botActions';
import { toBotRef, toHedgeDrawerBotRef } from '@/features/bots/actions/botRef';
import { signalLogRow } from '@/features/bots/bot-types/signal/drawer/signalLogRow';
import { dcaDealToOpenTrade } from '@/lib/utils/dcaDealToOpenTrade';
import { DCATypeEnum, type DCADeals } from '@/types';

// Spec 347: a Signal Bot runs on the standard bot framework — same route
// family, same actions layer, same deal mapping, same events-style feed.

const ctx: BotActionContext = {
  readOnly: false,
  viewOnly: false,
  starred: false,
  pending: {},
};

const signalWrapper = {
  _id: 'sig-1',
  kind: 'signal',
  status: 'open',
  bots: [
    { _id: 'leg-l', settings: { name: 'S', strategy: 'LONG' } },
    { _id: 'leg-s', settings: { name: 'S', strategy: 'SHORT' } },
  ],
};

describe('Signal Bot on the standard bot framework', () => {
  it('has the standard route family under /signal', () => {
    const spec = BOT_ROUTE_SPECS.find((s) => s.basePath === '/signal');
    expect(spec).toBeTruthy();
    expect(spec?.listPage).toBeTruthy();
    expect(spec?.newPage).toBeTruthy();
    expect(spec?.editPage).toBeTruthy();
  });

  it('a Signal Bot is a hedge DCA bot to the actions, flagged signal', () => {
    const ref = toBotRef(signalWrapper, 'hedgeDca');
    expect(ref.signal).toBe(true);
    expect(ref.kind).toBe('hedgeDca');
    // No per-leg start dialog: its sides follow the signals.
    expect(ref.hedge?.spot).toBe(false);
    const drawerRef = toHedgeDrawerBotRef({
      kind: 'hedgeDca',
      wrapperId: 'sig-1',
      wrapperStatus: 'open',
      name: 'S',
      legs: signalWrapper.bots,
      wrapper: signalWrapper,
    });
    expect(drawerRef.signal).toBe(true);
    expect(toBotRef({ ...signalWrapper, kind: 'hedge' }, 'hedgeDca').signal).toBeUndefined();
  });

  it('offers edit / start / stop / delete but no clone or share configuration', () => {
    const ref = toBotRef(signalWrapper, 'hedgeDca');
    const visible = (id: Parameters<typeof getBotActionDef>[0]) =>
      isBotActionVisible(getBotActionDef(id), ref, ctx);
    expect(visible('edit')).toBe(true);
    expect(visible('stop')).toBe(true);
    expect(visible('delete')).toBe(true);
    expect(visible('clone')).toBe(false);
    expect(visible('shareConfig')).toBe(false);
    const hedge = toBotRef({ ...signalWrapper, kind: 'hedge' }, 'hedgeDca');
    expect(isBotActionVisible(getBotActionDef('clone'), hedge, ctx)).toBe(true);
  });

  it('a Signal Bot deal maps to a Signal trade', () => {
    const deal = {
      _id: 'd1',
      botId: 'leg-l',
      type: DCATypeEnum.signal,
      symbol: { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT' },
      status: 'open',
      strategy: 'LONG',
    } as unknown as DCADeals;
    expect(dcaDealToOpenTrade(deal).type).toBe('Signal');
    expect(
      dcaDealToOpenTrade({ ...deal, type: DCATypeEnum.regular }).type
    ).toBe('DCA');
  });

  it('a signal log entry becomes an events-feed row', () => {
    const row = signalLogRow(
      {
        _id: 'e1',
        symbol: 'BTCUSDT',
        action: 'enterLong',
        outcome: 'refused',
        reason: 'Pair is not in this bot',
        receivedAt: 1_800_000_000_000,
        finishedAt: 1_800_000_000_100,
        lagMs: 200_000,
        dealIds: ['d1'],
      },
      { deals: [], maxAgeSec: 120 }
    );
    expect(row.title).toBe('Enter long');
    expect(row.label).toBe('Refused');
    expect(row.variant).toBe('error');
    expect(row.symbol).toBe('BTCUSDT');
    expect(row.description).toBe('Pair is not in this bot');
    expect(row.ids).toEqual([{ id: 'd1', label: 'Deal ID' }]);
    expect(row.details).toBeTruthy();

    const test = signalLogRow(
      {
        _id: 'e2',
        action: 'strategy',
        outcome: 'noop',
        test: true,
        receivedAt: 1,
        finishedAt: 2,
      },
      { deals: [] }
    );
    expect(test.label).toBe('No action · Test');
    expect(test.muted).toBe(true);

    const running = signalLogRow(
      { _id: 'e3', receivedAt: 1, finishedAt: null, outcome: null },
      { deals: [] }
    );
    expect(running.label).toBe('Running');
  });
});
