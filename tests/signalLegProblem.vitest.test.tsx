import React from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { BotTypeChip } from '@/components/ui/chip/BotTypeChip';
import { SignalStatusBadge } from '@/features/bots/bot-types/signal/SignalStatusBadge';
import {
  legProblemLabel,
  signalLegProblem,
} from '@/features/bots/bot-types/signal/signalBotStatus';
import {
  getDealActionItems,
  isSignalDeal,
} from '@/features/deals/actions/dealActionRegistry';
import { dealRefFromTrade } from '@/features/deals/actions/dealRef';
import { BotTypesEnum } from '@/types';
import type { TransformedTrade } from '@/types/dcaDeal';
import type { SignalBot } from '@/types/signalBot';

// Spec 347: a Signal Bot whose side did not start must not read "Running",
// and a Signal Bot deal in the shared deal drawer is a Signal deal, without
// the DCA ladder controls.

afterEach(() => cleanup());

const reason =
  'The short side is not running: Cannot start when existing position not met bot settings. Leverage in active position is 5, but in settings 3.';

const bot = (over: Partial<SignalBot> = {}): SignalBot => ({
  _id: 'b',
  status: 'open',
  legProblem: { side: 'short', status: 'closed', reason },
  ...over,
});

describe('Signal Bot side that is not running', () => {
  test('only a running bot reports it', () => {
    expect(signalLegProblem(bot())?.side).toBe('short');
    expect(signalLegProblem(bot({ status: 'closed' }))).toBeNull();
    expect(signalLegProblem(bot({ legProblem: null }))).toBeNull();
  });

  test('labels name the side', () => {
    expect(legProblemLabel({ side: 'long' })).toBe('Long side down');
    expect(legProblemLabel({ side: 'short' })).toBe('Short side down');
    expect(legProblemLabel({ side: 'both' })).toBe('Both sides down');
  });

  test('the badge shows the side instead of Running, reason on hover', () => {
    render(<SignalStatusBadge bot={bot()} />);
    expect(screen.queryByText('Running')).toBeNull();
    const badge = screen.getByTestId('signal-leg-problem');
    expect(badge.textContent).toBe('Short side down');
    fireEvent.mouseEnter(badge.parentElement ?? badge);
    expect(screen.getAllByText(reason).length).toBeGreaterThan(0);
  });

  test('a healthy or stopped bot keeps its plain badge', () => {
    render(<SignalStatusBadge bot={bot({ legProblem: null })} />);
    expect(screen.getByText('Running')).toBeTruthy();
    cleanup();
    render(<SignalStatusBadge bot={bot({ status: 'closed' })} />);
    expect(screen.getByText('Stopped')).toBeTruthy();
  });
});

const trade = (over: Partial<TransformedTrade> = {}): TransformedTrade => ({
  id: 'deal-1',
  active: true,
  type: 'Signal',
  symbol: 'BTCUSDT',
  strategy: 'LONG',
  status: 'open',
  exchange: 'paperBinanceUsdm',
  botId: 'leg-1',
  currentBalance: { base: 0, quote: 0 },
  usage: { current: { base: 0, quote: 0 } },
  levels: { complete: 1, all: 1 },
  ...over,
});

describe('Signal Bot deal in the deal drawer', () => {
  test('has no Next DCA, DCA levels or move out; keeps add / reduce / close', () => {
    const ref = dealRefFromTrade(trade());
    expect(isSignalDeal(ref)).toBe(true);
    const ids = getDealActionItems(ref, 'dealDrawer').map((i) => i.id);
    expect(ids).not.toContain('executeNextDca');
    expect(ids).not.toContain('changeDcaLevels');
    expect(ids).not.toContain('moveToTerminal');
    expect(ids).toEqual(
      expect.arrayContaining(['addFunds', 'reduceFunds', 'close'])
    );
  });

  test('a plain DCA deal still offers Next DCA', () => {
    const ref = dealRefFromTrade(trade({ type: 'DCA' }));
    expect(isSignalDeal(ref)).toBe(false);
    const ids = getDealActionItems(ref, 'dealDrawer').map((i) => i.id);
    expect(ids).toContain('executeNextDca');
  });

  test('the type chip reads Signal', () => {
    render(<BotTypeChip botType={BotTypesEnum.dca} label="Signal" />);
    expect(screen.getByText('Signal')).toBeTruthy();
    expect(screen.queryByText('DCA')).toBeNull();
  });
});
