/**
 * Runner note: `.vitest.test.tsx` (renders a hook). Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/web3WalletConnectTimeout.vitest.test.tsx`.
 *
 * connectWallet against a wallet that never answers: after
 * WALLET_CONNECT_TIMEOUT_MS it fails with a message and stops loading, so the
 * Hyperliquid connect / renew button can be used again. A wallet that answers
 * still connects as before.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';

import {
  useWeb3Wallet,
  WALLET_CONNECT_TIMEOUT_MS,
  WALLET_NO_RESPONSE_ERROR,
  WALLET_REQUEST_PENDING_ERROR,
  type WalletProvider,
} from '../src/hooks/useWeb3Wallet';

const ADDRESS = '0x1111111111111111111111111111111111111111';

type Request = (args: { method: string; params?: unknown[] }) => Promise<unknown>;

/** An EIP-1193 wallet; `requestAccounts` decides how eth_requestAccounts goes. */
const wallet = (requestAccounts: () => Promise<unknown>): WalletProvider => {
  const request: Request = async ({ method }) => {
    switch (method) {
      case 'eth_requestAccounts':
        return requestAccounts();
      case 'eth_accounts':
        return [ADDRESS];
      case 'eth_chainId':
        return '0xa4b1';
      case 'net_version':
        return '42161';
      default:
        throw Object.assign(new Error(`unsupported ${method}`), { code: 4200 });
    }
  };
  return {
    name: 'MetaMask',
    detected: true,
    provider: { request, on: () => {}, removeListener: () => {} },
  };
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useWeb3Wallet connectWallet', () => {
  it('gives up with a message when the wallet never answers, then lets the user retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { result } = renderHook(() => useWeb3Wallet());

    let outcome: Promise<unknown> | undefined;
    act(() => {
      outcome = result.current.connectWallet(wallet(() => new Promise(() => {})));
    });
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(WALLET_CONNECT_TIMEOUT_MS - 1);
    });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.error).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await expect(outcome).resolves.toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe(WALLET_NO_RESPONSE_ERROR);
    expect(result.current.walletState.isConnected).toBe(false);
  });

  it('ignores a late answer from an attempt that already timed out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { result } = renderHook(() => useWeb3Wallet());
    let answer: (v: unknown) => void = () => {};

    act(() => {
      void result.current.connectWallet(
        wallet(() => new Promise((resolve) => (answer = resolve)))
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WALLET_CONNECT_TIMEOUT_MS);
    });
    expect(result.current.error).toBe(WALLET_NO_RESPONSE_ERROR);

    await act(async () => {
      answer([ADDRESS]);
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(result.current.walletState.isConnected).toBe(false);
    expect(result.current.error).toBe(WALLET_NO_RESPONSE_ERROR);
    expect(result.current.isLoading).toBe(false);
  });

  it('says a request is already waiting when the wallet answers -32002', async () => {
    const { result } = renderHook(() => useWeb3Wallet());
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.connectWallet(
        wallet(() =>
          Promise.reject(
            Object.assign(new Error('Request already pending'), { code: -32002 })
          )
        )
      );
    });
    expect(outcome).toBeNull();
    expect(result.current.error).toBe(WALLET_REQUEST_PENDING_ERROR);
    expect(result.current.isLoading).toBe(false);
  });

  it('still connects a wallet that answers', async () => {
    const { result } = renderHook(() => useWeb3Wallet());
    let outcome: { account: string | null; isCorrectChain: boolean } | null =
      null;
    await act(async () => {
      outcome = await result.current.connectWallet(
        wallet(async () => [ADDRESS])
      );
    });
    expect(outcome).toMatchObject({ isCorrectChain: true });
    expect(
      (outcome as { account: string | null } | null)?.account?.toLowerCase()
    ).toBe(ADDRESS);
    expect(result.current.walletState.isConnected).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('keeps the user-rejection message as before', async () => {
    const { result } = renderHook(() => useWeb3Wallet());
    await act(async () => {
      await result.current.connectWallet(
        wallet(() =>
          Promise.reject(
            Object.assign(new Error('User rejected the request.'), { code: 4001 })
          )
        )
      );
    });
    expect(result.current.error).toBe(
      'Failed to connect wallet: User rejected the request.'
    );
    expect(result.current.isLoading).toBe(false);
  });
});
