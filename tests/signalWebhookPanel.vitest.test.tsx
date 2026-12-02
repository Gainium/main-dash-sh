import React from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const regen = vi.hoisted(() => ({ calls: [] as string[], next: 'new-secret' }));
vi.mock('@/hooks/useSignalBots', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useSignalBots')>();
  return {
    ...actual,
    useRegenerateSignalSecret: () => ({
      isPending: false,
      mutateAsync: async (botId: string) => {
        regen.calls.push(botId);
        return regen.next;
      },
    }),
  };
});

import { SignalWebhookPanel } from '@/features/bots/bot-types/signal/SignalWebhookPanel';

// The Signal Bot alert panel: the strategy message carries the container uuid,
// and the manual tab hides the short actions while shorting is off.

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

const renderPanel = (allowShort: boolean, uuid = 'u') =>
  render(
    <Providers>
      <SignalWebhookPanel uuid={uuid} allowShort={allowShort} />
    </Providers>
  );

afterEach(() => {
  regen.calls = [];
  cleanup();
  vi.unstubAllGlobals();
});

describe('SignalWebhookPanel', () => {
  test('shows the webhook URL and the strategy message with the uuid', () => {
    renderPanel(false, 'container-uuid');
    expect(screen.getByText(/trade_signal$/)).toBeTruthy();
    const msg = screen.getByTestId('signal-message-strategy').textContent;
    expect(JSON.parse(msg ?? '{}')).toMatchObject({
      uuid: 'container-uuid',
      action: 'strategy',
    });
  });

  test('manual tab lists only the long actions when shorting is off', () => {
    renderPanel(false);
    const tab = screen.getByRole('tab', { name: 'Manual actions' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    expect(screen.queryByTestId('signal-message-enterLong')).toBeTruthy();
    expect(screen.queryByTestId('signal-message-exitLong')).toBeTruthy();
    expect(screen.queryByTestId('signal-message-enterShort')).toBeNull();
  });

  test('sends the strategy test signal to the webhook URL and shows the reason', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'OK',
        reason: 'Test signal: nothing was traded.',
        data: { test: true, plan: ['open long'] },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const onTestSent = vi.fn();
    render(
      <Providers>
        <SignalWebhookPanel
          uuid="c-uuid"
          secret="s3cret"
          allowShort={true}
          pairs={['BTCUSDT']}
          exchange="binance"
          onTestSent={onTestSent}
        />
      </Providers>
    );
    fireEvent.click(screen.getByTestId('signal-test-strategy'));
    await waitFor(() => expect(onTestSent).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/trade_signal$/);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      uuid: 'c-uuid',
      secret: 's3cret',
      action: 'strategy',
      symbol: 'BTCUSDT',
      test: true,
    });
    // The plan is what the user needs to see, not the generic reason.
    expect(screen.getByText('Nothing traded. Would: open long')).toBeTruthy();
  });

  test('without the secret: placeholder in the message, no test, no regenerate', () => {
    render(
      <Providers>
        <SignalWebhookPanel
          uuid="c"
          allowShort={false}
          pairs={['BTCUSDT']}
          botId="b1"
        />
      </Providers>
    );
    const msg = JSON.parse(
      screen.getByTestId('signal-message-strategy').textContent ?? '{}'
    );
    expect(msg.secret).toBe('<secret>');
    expect(screen.queryByTestId('signal-regenerate-secret')).toBeNull();
    expect(
      (screen.getByTestId('signal-test-strategy') as HTMLButtonElement).disabled
    ).toBe(true);
  });

  test('shows the secret and replaces it after a confirmed regenerate', async () => {
    render(
      <Providers>
        <SignalWebhookPanel
          uuid="c"
          secret="old-secret"
          allowShort={false}
          botId="bot-1"
        />
      </Providers>
    );
    expect(screen.getByTestId('signal-secret').textContent).toBe('old-secret');
    const msg = () =>
      JSON.parse(
        screen.getByTestId('signal-message-strategy').textContent ?? '{}'
      );
    expect(Object.keys(msg()).slice(0, 2)).toEqual(['uuid', 'secret']);
    expect(msg().secret).toBe('old-secret');

    fireEvent.click(screen.getByTestId('signal-regenerate-secret'));
    // The themed confirm dialog, not a browser confirm().
    expect(screen.getByText('Create a new secret?')).toBeTruthy();
    expect(regen.calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Create new secret' }));
    await waitFor(() =>
      expect(screen.getByTestId('signal-secret').textContent).toBe('new-secret')
    );
    expect(regen.calls).toEqual(['bot-1']);
    expect(msg().secret).toBe('new-secret');
  });
});
