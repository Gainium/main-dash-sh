import React from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
});
