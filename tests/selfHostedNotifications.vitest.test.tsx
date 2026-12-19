/**
 * Runner note: `.vitest.test.tsx` — run it from the cloud parent:
 * `NODE_ENV=development npx vitest run core/tests/selfHostedNotifications.vitest.test.tsx`.
 *
 * Telegram and email alerts on a self-hosted build: the channel rows, the two
 * columns of the notifications table and the two setup dialogs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  calls: [] as { query: string; variables?: Record<string, unknown> }[],
  answer: (_query: string): unknown => ({}),
}));

vi.mock('@/config/mode', () => ({ MODE: 'sh', IS_CLOUD: false, IS_SH: true }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/stores/authStore', () => ({
  useAuthStore: (pick: (s: unknown) => unknown) =>
    pick({ tokens: { accessToken: 't' } }),
}));
vi.mock('@/lib/api', () => ({
  GraphQLClient: class {
    async request(query: string, variables?: Record<string, unknown>) {
      api.calls.push({ query, ...(variables ? { variables } : {}) });
      const field = /\{\s*(\w+)/.exec(query.slice(query.indexOf('{')))?.[1];
      return { [field as string]: api.answer(query) };
    }
  },
}));

import { NotificationChannelCards } from '@/components/settings/selfHostedNotifications/NotificationChannelCards';
import {
  NotificationCells,
  NotificationHeaders,
} from '@/components/settings/selfHostedNotifications/NotificationColumns';
import { toast } from '@/lib/toast';

const telegram = {
  botUsername: 'my_bot',
  connected: true,
  chatName: '@me',
  linkUrl: null as string | null,
  error: null as string | null,
};
const email = {
  host: 'smtp.x',
  port: 587,
  security: 'starttls',
  user: 'me',
  hasPassword: true,
  from: 'a@b.c',
  to: 'd@e.f',
  error: null,
};
const data = (over: object = {}) => ({
  telegram: null,
  email: null,
  availableEvents: ['botError', 'dealStarted'],
  telegramEvents: ['botError'],
  emailEvents: [],
  ...over,
});
const ok = (over: object = {}) => ({
  status: 'OK',
  reason: null,
  data: data(over),
});

const show = async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NotificationChannelCards />
      <table>
        <thead>
          <tr>
            <NotificationHeaders />
          </tr>
        </thead>
        <tbody>
          <tr>
            <NotificationCells type="botError" />
          </tr>
          <tr>
            <NotificationCells type="dealStarted" />
          </tr>
          <tr data-testid="not-offered">
            <NotificationCells type="dailyProfit" />
          </tr>
        </tbody>
      </table>
    </QueryClientProvider>
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
};
const flush = (ms = 10) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const box = (name: RegExp) => screen.getByRole('checkbox', { name });
const sent = (name: string) =>
  api.calls.filter((c) => c.query.includes(`mutation ${name}`));

describe('self-hosted Telegram and email alerts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.calls = [];
    api.answer = () => ok();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows nothing when the API does not know the query', async () => {
    api.answer = () => {
      throw new Error('Cannot query field');
    };
    await show();
    expect(screen.queryByText('Telegram')).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('an event can be ticked only once its channel is connected', async () => {
    api.answer = () => ok({ telegram });
    await show();
    expect(box(/telegram: bot error/i)).toHaveProperty('disabled', false);
    expect(box(/telegram: bot error/i).getAttribute('aria-checked')).toBe(
      'true'
    );
    expect(box(/email: bot error/i)).toHaveProperty('disabled', true);
  });

  it('an event the server never sends has no checkbox', async () => {
    await show();
    const row = screen.getByTestId('not-offered');
    expect(row.querySelectorAll('td')).toHaveLength(2);
    expect(row.querySelector('[role=checkbox]')).toBeNull();
  });

  it('two quick clicks both survive', async () => {
    api.answer = () => ok({ telegram, email });
    await show();
    fireEvent.click(box(/telegram: deal started/i));
    fireEvent.click(box(/email: deal started/i));
    await flush();
    expect(sent('saveNotificationEvents').at(-1)?.variables).toEqual({
      telegram: ['botError', 'dealStarted'],
      email: ['dealStarted'],
    });
  });

  it('a failed test says why, and the reason stays on the row', async () => {
    api.answer = (q) =>
      q.includes('mutation')
        ? { status: 'NOTOK', reason: 'bot is blocked', data: null }
        : ok({ telegram: { ...telegram, error: 'bot is blocked' } });
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Send test' }));
    await flush();
    expect(toast.error).toHaveBeenCalledWith('bot is blocked');
    expect(screen.getByText('bot is blocked')).toBeTruthy();
  });

  it('Telegram: token, then Start, then connected', async () => {
    const waiting = {
      ...telegram,
      connected: false,
      chatName: null,
      linkUrl: 'https://t.me/my_bot?start=abc',
    };
    let started = false;
    api.answer = (q) => {
      if (q.includes('connectNotificationTelegram'))
        return ok({ telegram: waiting });
      if (q.includes('linkNotificationTelegramChat'))
        return ok({ telegram: started ? telegram : waiting });
      return ok();
    };
    await show();
    const connect = screen.getAllByRole('button', { name: 'Connect' })[0];
    fireEvent.click(connect as HTMLElement);
    fireEvent.change(screen.getByLabelText('Bot token'), {
      target: { value: '1:A' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await flush();
    expect(
      screen.getByRole('link', { name: /@my_bot/ }).getAttribute('href')
    ).toBe(waiting.linkUrl);
    await flush(3100);
    expect(screen.queryByRole('dialog')).not.toBeNull();
    started = true;
    await flush(3100);
    expect(screen.queryByRole('dialog')).toBeNull();
    const polls = sent('linkNotificationTelegramChat').length;
    await flush(10_000);
    expect(sent('linkNotificationTelegramChat')).toHaveLength(polls);
  });

  it('email: opens with what is saved, never the password', async () => {
    api.answer = () => ok({ email });
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('SMTP server')).toHaveProperty(
      'value',
      'smtp.x'
    );
    expect(screen.getByLabelText('Password')).toHaveProperty('value', '');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await flush();
    expect(sent('connectNotificationEmail')[0]?.variables).toEqual({
      input: {
        host: 'smtp.x',
        port: 587,
        security: 'starttls',
        user: 'me',
        password: '',
        from: 'a@b.c',
        to: 'd@e.f',
      },
    });
  });
});
