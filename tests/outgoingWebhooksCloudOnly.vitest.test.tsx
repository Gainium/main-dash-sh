import React from 'react';
import { describe, test, expect, afterEach, beforeEach, vi } from 'vitest';
import { render as rtlRender, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// jsdom has no ResizeObserver (the tab list measures itself).
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const render = (ui: React.ReactElement) =>
  rtlRender(<MemoryRouter>{ui}</MemoryRouter>);

// Outgoing bot webhooks are a cloud-only feature: the self-hosted backend has
// no webhook-options API and sends no outgoing webhooks. A self-hosted build
// must show only the Incoming (TradingView) webhook surface — no Outgoing tab
// and no options query — while the cloud build keeps both tabs.

const mode = vi.hoisted(() => ({ cloud: false }));
vi.mock('@/config/mode', () => ({
  get IS_CLOUD() {
    return mode.cloud;
  },
  get IS_SH() {
    return !mode.cloud;
  },
  get MODE() {
    return mode.cloud ? 'cloud' : 'sh';
  },
}));

const webhookHooks = vi.hoisted(() => ({
  options: vi.fn((_botId: string | undefined) => ({
    data: undefined,
    isLoading: false,
  })),
}));
vi.mock('@/hooks/useBotWebhooks', () => ({
  useBotWebhook: () => ({
    data: null,
    revealed: false,
    reveal: async () => {},
    replaceAddress: async () => {},
    requireSecret: async () => {},
    pending: null,
    error: null,
    available: true,
  }),
  useBotWebhookOptions: (botId: string | undefined) =>
    webhookHooks.options(botId),
  useUpdateBotWebhookOptions: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useWebhookEligibility', () => ({
  useWebhookEligibility: () => ({
    isLocked: false,
    canInteract: true,
    showUpgradeMessage: false,
    showDowngradeWarning: false,
  }),
}));

vi.mock('@/services/telemetry/webhookTelemetry', () => ({
  trackWebhookCopyInteraction: vi.fn(),
  trackWebhookSurfaceView: vi.fn(),
  trackWebhookUpgradeClick: vi.fn(),
}));

vi.mock('@/components/widgets/bots/drawer/DrawerSection', () => ({
  DrawerSection: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@/features/bots/widgets/BotForm/providers/BotFormQueryProvider', () => ({
  useBotFormQuery: () => ({
    botId: 'bot-1',
    bot: { _id: 'bot-1', uuid: 'uuid-1' },
  }),
}));

vi.mock('@/contexts/bots/form/BotFormProvider', () => ({
  useBotFormSelector: () => undefined,
  useBotFormTopLevelSelector: () => undefined,
}));

import { BotWebhookSettings } from '@/features/bots/bot-types/dca/form/sections/BotWebhookSettings';
import { DrawerWebhookInfo } from '@/components/widgets/bots/drawer/DrawerWebhookInfo';

const drawerBot = {
  _id: 'bot-1',
  uuid: 'uuid-1',
  settings: {},
  symbol: [],
} as unknown as React.ComponentProps<typeof DrawerWebhookInfo>['bot'];

beforeEach(() => {
  webhookHooks.options.mockClear();
});
afterEach(() => {
  cleanup();
});

describe('Outgoing webhooks are cloud-only', () => {
  test('self-hosted bot form: no Outgoing tab, options query disabled', () => {
    mode.cloud = false;
    render(<BotWebhookSettings />);
    expect(screen.queryByRole('tab', { name: /outgoing/i })).toBeNull();
    expect(screen.queryByText('Outgoing Webhooks')).toBeNull();
    expect(screen.getByText('Webhook endpoint')).toBeTruthy();
    expect(webhookHooks.options).toHaveBeenCalled();
    for (const [botId] of webhookHooks.options.mock.calls) {
      expect(botId).toBeUndefined();
    }
  });

  test('cloud bot form: both tabs, options query enabled', () => {
    mode.cloud = true;
    render(<BotWebhookSettings />);
    expect(screen.getByRole('tab', { name: /incoming/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /outgoing/i })).toBeTruthy();
    expect(webhookHooks.options).toHaveBeenLastCalledWith('bot-1');
  });

  test('self-hosted bot drawer: Incoming only, no tab bar', () => {
    mode.cloud = false;
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    expect(screen.queryByRole('tab', { name: /outgoing/i })).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  test('cloud bot drawer: Incoming and Outgoing tabs', () => {
    mode.cloud = true;
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    expect(screen.getByRole('tab', { name: /incoming/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /outgoing/i })).toBeTruthy();
  });
});
