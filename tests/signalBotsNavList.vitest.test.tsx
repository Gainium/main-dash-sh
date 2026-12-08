import React from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { getNavigationSections } from '@/components/layout/navigationConfig';
import { SignalBotsNavList } from '@/features/bots/bot-types/signal/SignalBotsNavList';
import {
  SIGNAL_NAV_LIST_LIMIT,
  signalBotNavName,
  sortSignalBotsForNav,
} from '@/features/bots/bot-types/signal/signalBotsNav';
import { registerSignalBots } from '@/features/bots/bot-types/signal/registerSignalBots';
import type { SignalListBot } from '@/types/signalBot';

// Spec 347: the sidebar's Signal Bots entry has the same › submenu as the
// other bot types, listing the user's Signal Bots (status dot, pair, name),
// each linking to its drawer.

const signalBots = vi.hoisted(() => ({
  bots: [] as unknown[],
  isLoading: false,
}));

vi.mock('@/hooks/useSignalBots', () => ({
  useSignalBots: () => signalBots,
  useCanUseSignalBots: () => true,
  useSignalBotsNavVisible: () => true,
  useSignalBotsNavBadge: () => undefined,
}));

vi.mock('@/components/widgets/shared/CoinPair', () => ({
  default: ({ symbols }: { symbols?: string[] }) => (
    <span data-testid="coin-pair">{symbols?.join(',')}</span>
  ),
}));

afterEach(() => cleanup());

const bot = (
  id: string,
  name: string,
  status: string,
  symbols: string[] = ['BTCUSDT']
): SignalListBot =>
  ({
    _id: id,
    status,
    symbol: symbols.map((symbol) => ({ key: symbol, value: { symbol } })),
    bots: [
      { settings: { strategy: 'LONG', name } },
      { settings: { strategy: 'SHORT', name } },
    ],
  }) as unknown as SignalListBot;

const renderList = (path = '/signal') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <SignalBotsNavList />
    </MemoryRouter>
  );

describe('Signal Bots sidebar submenu', () => {
  test('the nav entry has a submenu (the › toggle) next to its +', () => {
    registerSignalBots();
    const item = getNavigationSections()
      .flatMap((s) => s.items)
      .find((i) => i.id === 'signal-bots');
    expect(item?.submenu).toBe(SignalBotsNavList);
    expect(item?.action?.href).toBe('/signal/new');
  });

  test('lists running bots first, each linking to its drawer', () => {
    signalBots.bots = [
      bot('a', 'Zeta', 'closed'),
      bot('b', 'Alpha', 'open', ['ETHUSDT', 'SOLUSDT']),
      bot('c', 'Beta', 'error'),
    ];
    renderList();
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      'ETHUSDTAlpha',
      'BTCUSDTBeta',
      'BTCUSDTZeta',
    ]);
    expect(links[0].getAttribute('href')).toBe('/signal/view/b');
    // First pair only.
    expect(screen.getAllByTestId('coin-pair')[0].textContent).toBe('ETHUSDT');
    // Status dot carries the status label.
    expect(links[0].querySelector('[aria-label="Open"]')).not.toBeNull();
  });

  test('marks the bot whose drawer is open', () => {
    signalBots.bots = [bot('a', 'Alpha', 'open'), bot('b', 'Beta', 'open')];
    renderList('/signal/view/b');
    const active = screen
      .getAllByRole('link')
      .find((l) => l.className.includes('bg-primary/10'));
    expect(active?.getAttribute('href')).toBe('/signal/view/b');
  });

  test('caps the list and links to all bots', () => {
    signalBots.bots = Array.from({ length: SIGNAL_NAV_LIST_LIMIT + 2 }, (_, i) =>
      bot(`id${i}`, `Bot ${String(i).padStart(2, '0')}`, 'open')
    );
    renderList();
    const all = screen.getByText(`All Signal Bots (${SIGNAL_NAV_LIST_LIMIT + 2})`);
    expect(all.getAttribute('href')).toBe('/signal');
    expect(screen.getAllByRole('link')).toHaveLength(SIGNAL_NAV_LIST_LIMIT + 1);
  });

  test('no bots: one line, no links', () => {
    signalBots.bots = [];
    renderList();
    expect(screen.getByText('No Signal Bots yet')).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  test('name falls back to either side, then a generic label', () => {
    expect(
      signalBotNavName({
        bots: [{ settings: { strategy: 'SHORT', name: 'S' } }],
      } as unknown as SignalListBot)
    ).toBe('S');
    expect(signalBotNavName({ bots: [] } as unknown as SignalListBot)).toBe(
      'Signal Bot'
    );
    expect(sortSignalBotsForNav([])).toEqual([]);
  });
});
