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

import { SignalWebhookPanel } from '@/features/bots/bot-types/signal/SignalWebhookPanel';

// The Signal Bot alert panel: the strategy message carries the container uuid,
// and the manual tab hides the short actions while shorting is off.

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const renderPanel = (allowShort: boolean, uuid = 'u') =>
  render(
    <MemoryRouter>
      <SignalWebhookPanel uuid={uuid} allowShort={allowShort} />
    </MemoryRouter>
  );

afterEach(() => {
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
      <MemoryRouter>
        <SignalWebhookPanel
          uuid="c-uuid"
          allowShort={true}
          pairs={['BTCUSDT']}
          exchange="binance"
          onTestSent={onTestSent}
        />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByTestId('signal-test-strategy'));
    await waitFor(() => expect(onTestSent).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/trade_signal$/);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      uuid: 'c-uuid',
      action: 'strategy',
      symbol: 'BTCUSDT',
      test: true,
    });
    // The plan is what the user needs to see, not the generic reason.
    expect(screen.getByText('Nothing traded. Would: open long')).toBeTruthy();
  });
});
