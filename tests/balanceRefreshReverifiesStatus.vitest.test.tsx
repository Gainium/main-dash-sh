/**
 * Runner note: `.vitest.test.tsx`. Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/balanceRefreshReverifiesStatus.vitest.test.tsx`.
 *
 * Spec 197 §1: a balance refresh on the accounts/portfolio page also
 * re-verifies every connection (`updateStatus`), as the legacy dashboard does
 * after its own balance refresh. Without it, a stored "not working" flag is
 * never re-checked and stays on a key that still trades.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const service = {
  updateBalance: vi.fn(async () => {
    calls.push('updateBalance');
    return { message: 'ok' };
  }),
  updateStatus: vi.fn(async () => {
    calls.push('updateStatus');
    return [];
  }),
};

vi.mock('../src/services/exchangeService', () => ({
  createExchangeService: () => service,
}));

import { useExchangeMutations } from '../src/hooks/useExchangeMutations';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider
    client={
      new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    }
  >
    {children}
  </QueryClientProvider>
);

describe('balance refresh re-verifies connection status (spec 197 §1)', () => {
  beforeEach(() => {
    calls.length = 0;
    service.updateBalance.mockClear();
    service.updateStatus.mockClear();
  });

  it('calls updateStatus after updateBalance', async () => {
    const { result } = renderHook(() => useExchangeMutations(), { wrapper });
    await act(async () => {
      await result.current.updateBalance.mutateAsync({ skipSnapshot: false });
    });
    expect(calls).toEqual(['updateBalance', 'updateStatus']);
  });

  it('a failed re-verify does not fail the balance refresh (§2)', async () => {
    service.updateStatus.mockImplementationOnce(async () => {
      calls.push('updateStatus');
      throw new Error('Cannot update status');
    });
    const { result } = renderHook(() => useExchangeMutations(), { wrapper });
    await act(async () => {
      await expect(
        result.current.updateBalance.mutateAsync({ skipSnapshot: false })
      ).resolves.toEqual({ message: 'ok' });
    });
    expect(calls).toEqual(['updateBalance', 'updateStatus']);
  });

  it('a failed balance refresh does not re-verify (§2)', async () => {
    service.updateBalance.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    const { result } = renderHook(() => useExchangeMutations(), { wrapper });
    await act(async () => {
      await expect(
        result.current.updateBalance.mutateAsync({ skipSnapshot: false })
      ).rejects.toThrow('boom');
    });
    expect(service.updateStatus).not.toHaveBeenCalled();
  });
});
