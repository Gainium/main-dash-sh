/**
 * Runner note: run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/hyperliquidSignerOnArbitrumTimeout.vitest.test.ts`.
 *
 * signerOnArbitrum runs while the Hyperliquid connect button shows
 * "Connecting Wallet…". A wallet that answers eth_requestAccounts but never
 * answers a later step (the network switch most often: its prompt can stay
 * hidden in the extension) used to keep that button spinning forever. Every
 * step is now bounded by WALLET_CONNECT_TIMEOUT_MS and fails with a message
 * naming the step, so the caller resets to 'error' and Connect works again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signerOnArbitrum, ARBITRUM_STEP_ERRORS } from '@/utils/hyperliquid';
import { WALLET_CONNECT_TIMEOUT_MS } from '@/hooks/useWeb3Wallet';

const ACCOUNT = '0x8651b1ede17ea02f5ff3a7354f732f924062cec0';
const never = () => new Promise<never>(() => {});

/** EIP-1193 wallet on Ethereum mainnet; `override` replaces one method. */
const wallet = (override: Record<string, () => Promise<unknown>>) => {
  let chain = '0x1';
  return {
    async request({ method, params }: { method: string; params?: unknown[] }) {
      if (override[method]) return override[method]();
      switch (method) {
        case 'eth_chainId':
          return chain;
        case 'eth_accounts':
        case 'eth_requestAccounts':
          return [ACCOUNT];
        case 'wallet_switchEthereumChain':
        case 'wallet_addEthereumChain':
          chain = (params?.[0] as { chainId: string }).chainId;
          return null;
        default:
          return null;
      }
    },
  };
};

afterEach(() => vi.useRealTimers());

const settleAfter = async (p: Promise<unknown>, ms: number) => {
  let state: 'pending' | 'rejected' | 'resolved' = 'pending';
  let error: unknown;
  p.then(
    () => (state = 'resolved'),
    (e) => {
      state = 'rejected';
      error = e;
    }
  );
  await vi.advanceTimersByTimeAsync(ms);
  return { state: state as string, error };
};

describe('signerOnArbitrum — a wallet that stops answering', () => {
  it('network switch never answered: fails with the switch message at the timeout, not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const p = signerOnArbitrum(
      wallet({ wallet_switchEthereumChain: never })
    );
    const early = await settleAfter(p, WALLET_CONNECT_TIMEOUT_MS - 1);
    expect(early.state).toBe('pending');
    const late = await settleAfter(p, 1);
    expect(late.state).toBe('rejected');
    expect((late.error as Error).message).toBe(ARBITRUM_STEP_ERRORS.switch);
  });

  it('add-chain (4902) never answered: fails with the add message', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const p = signerOnArbitrum(
      wallet({
        wallet_switchEthereumChain: async () => {
          throw Object.assign(new Error('Unrecognized chain'), { code: 4902 });
        },
        wallet_addEthereumChain: never,
      })
    );
    const r = await settleAfter(p, WALLET_CONNECT_TIMEOUT_MS);
    expect(r.state).toBe('rejected');
    expect((r.error as Error).message).toBe(ARBITRUM_STEP_ERRORS.add);
  });

  it('eth_chainId never answered: fails with the network message', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const p = signerOnArbitrum(wallet({ eth_chainId: never }));
    const r = await settleAfter(p, WALLET_CONNECT_TIMEOUT_MS);
    expect(r.state).toBe('rejected');
    expect((r.error as Error).message).toBe(ARBITRUM_STEP_ERRORS.chainId);
  });

  it('a switch already waiting in the wallet (-32002) says so at once', async () => {
    const p = signerOnArbitrum(
      wallet({
        wallet_switchEthereumChain: async () => {
          throw Object.assign(new Error('Request already pending'), {
            code: -32002,
          });
        },
      })
    );
    await expect(p).rejects.toThrow(ARBITRUM_STEP_ERRORS.switchPending);
  });

  it('a wallet that answers still switches and signs on Arbitrum', async () => {
    const signer = await signerOnArbitrum(wallet({}));
    expect(Number((await signer.provider?.getNetwork())?.chainId)).toBe(42161);
    expect((await signer.getAddress()).toLowerCase()).toBe(ACCOUNT);
  });
});
