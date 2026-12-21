import React from 'react';
import { describe, test, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  render as rtlRender,
  screen,
  cleanup,
  fireEvent,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// The bot drawer's Outgoing webhooks tab must show the webhooks stored for the
// bot and persist add / edit / delete through the same webhook-options API
// the bot form uses. Unsaved "Add Webhook" drafts stay local.

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const render = (ui: React.ReactElement) =>
  rtlRender(<MemoryRouter>{ui}</MemoryRouter>);

vi.mock('@/config/mode', () => ({
  IS_CLOUD: true,
  IS_SH: false,
  MODE: 'cloud',
}));

const stored = vi.hoisted(() => ({
  list: [] as Array<Record<string, unknown>>,
}));
const webhookHooks = vi.hoisted(() => ({
  options: vi.fn(),
  update: vi.fn(),
  mutate: vi.fn(),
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
  useBotWebhookOptions: (botId: string | undefined) => {
    webhookHooks.options(botId);
    return {
      data: botId ? { status: 'OK', reason: null, data: stored.list } : undefined,
      isLoading: false,
    };
  },
  useUpdateBotWebhookOptions: (botId: string | undefined) => {
    webhookHooks.update(botId);
    return { mutate: webhookHooks.mutate, isPending: false };
  },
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

import { DrawerWebhookInfo } from '@/components/widgets/bots/drawer/DrawerWebhookInfo';

const drawerBot = {
  _id: 'bot-1',
  uuid: 'uuid-1',
  settings: {},
  symbol: [],
} as unknown as React.ComponentProps<typeof DrawerWebhookInfo>['bot'];

const savedHook = {
  uuid: 'wh-1',
  trigger: 'startDeal',
  url: 'https://example.com/hook',
  method: 'POST',
  body: '{"a":1}',
};

const openOutgoing = () => {
  const tab = screen.getByRole('tab', { name: /outgoing/i });
  // Radix Tabs activates on mousedown.
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
};

beforeEach(() => {
  stored.list = [{ ...savedHook }];
  webhookHooks.options.mockClear();
  webhookHooks.update.mockClear();
  webhookHooks.mutate.mockReset();
});
afterEach(() => {
  cleanup();
});

describe('Bot drawer Outgoing webhooks persist (spec 177)', () => {
  test('§1.4 no options query until the Outgoing tab is shown', () => {
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    expect(webhookHooks.options).toHaveBeenCalled();
    for (const [id] of webhookHooks.options.mock.calls) {
      expect(id).toBeUndefined();
    }
  });

  test('§1.1 lists the webhooks stored for the bot', () => {
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    openOutgoing();
    expect(webhookHooks.options).toHaveBeenLastCalledWith('bot-1');
    expect(screen.getByText('https://example.com/hook')).toBeTruthy();
    expect(screen.queryByText('No outgoing webhooks configured')).toBeNull();
  });

  test('§1.2 saving an edit sends the full list with the webhook replaced', () => {
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    openOutgoing();
    expect(webhookHooks.update).toHaveBeenLastCalledWith('bot-1');
    fireEvent.click(screen.getByText('https://example.com/hook'));
    fireEvent.change(screen.getByPlaceholderText('https://...'), {
      target: { value: 'https://example.com/changed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(webhookHooks.mutate).toHaveBeenCalledTimes(1);
    const [sent] = webhookHooks.mutate.mock.calls[0];
    expect(sent).toEqual([
      { ...savedHook, url: 'https://example.com/changed' },
    ]);
  });

  test('§1.2 deleting a stored webhook sends the list without it', () => {
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    openOutgoing();
    fireEvent.click(screen.getByText('https://example.com/hook'));
    fireEvent.click(screen.getByRole('button', { name: /delete/i }));
    expect(webhookHooks.mutate).toHaveBeenCalledTimes(1);
    expect(webhookHooks.mutate.mock.calls[0][0]).toEqual([]);
  });

  test('§1.3 an added webhook is a local draft until saved, then appended', () => {
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    openOutgoing();
    fireEvent.click(screen.getByRole('button', { name: /add webhook/i }));
    expect(webhookHooks.mutate).not.toHaveBeenCalled();
    expect(screen.getByText('No URL set')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('https://...'), {
      target: { value: 'https://example.com/new' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(webhookHooks.mutate).toHaveBeenCalledTimes(1);
    const [sent] = webhookHooks.mutate.mock.calls[0];
    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual(savedHook);
    expect(sent[1]).toMatchObject({
      url: 'https://example.com/new',
      method: 'POST',
    });
    expect(sent[1].trigger).not.toBe('startDeal');
  });

  test('§1.3 deleting an unsaved draft sends nothing', () => {
    stored.list = [];
    render(<DrawerWebhookInfo widgetId="w" botId="bot-1" bot={drawerBot} />);
    openOutgoing();
    fireEvent.click(screen.getByRole('button', { name: /add webhook/i }));
    fireEvent.click(screen.getByRole('button', { name: /delete/i }));
    expect(webhookHooks.mutate).not.toHaveBeenCalled();
    expect(screen.getByText('No outgoing webhooks configured')).toBeTruthy();
  });
});
