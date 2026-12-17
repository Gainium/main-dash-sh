import { ethers, Wallet } from 'ethers';
import * as hl from '@nktkas/hyperliquid';
import { ExchangeEnum } from '@/types/exchange.types';
import { fetchBuilderAddress } from '@/utils/brokerCodes';
import {
  ARBITRUM_MAINNET_CHAIN_ID,
  ARBITRUM_MAINNET_PARAMS,
  REQUEST_ALREADY_PENDING,
  WALLET_CONNECT_TIMEOUT_MS,
} from '@/hooks/useWeb3Wallet';

/** Hex address type matching the Hyperliquid SDK's expectation */
type Hex = `0x${string}`;

/**
 * Generate a new agent wallet (private key)
 * This wallet will be used to sign trades on behalf of the main wallet
 */
export const generateAgentWallet = (): {
  address: string;
  privateKey: string;
} => {
  const wallet = Wallet.createRandom();
  return {
    address: wallet.address,
    privateKey: wallet.privateKey,
  };
};

/**
 * Every Gainium agent is approved under this name. Hyperliquid keeps one agent
 * per name, so approving a new one REPLACES the previous Gainium agent of the
 * same wallet — every other connection on that wallet must then be given the
 * new key too (see `hyperliquidSiblings`).
 */
export const GAINIUM_AGENT_NAME = 'GainiumTrading';

/** Hyperliquid caps agent validity at 180 days; one day of margin. */
export const AGENT_VALIDITY_DAYS = 179;

const approvalError = (label: string, e: unknown) => {
  const err = e as { response?: { response?: unknown } };
  return {
    success: false as const,
    error: label,
    details: err?.response?.response?.toString() || `${e}`,
  };
};

const exchangeClientFor = (signer: ethers.Signer) => {
  const isTestnet = import.meta.env['VITE_HYPERLIQUID_ENV'] === 'demo';
  const transport = new hl.HttpTransport({ isTestnet });
  return new hl.ExchangeClient({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    wallet: signer as any, // The SDK supports ethers signers
    transport,
    isTestnet,
  });
};

/** The EIP-1193 surface of an injected wallet (window.ethereum & co). */
export type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

/** What the user reads when the wallet leaves a step of signerOnArbitrum unanswered. */
export const ARBITRUM_STEP_ERRORS = {
  chainId:
    'Your wallet did not report its network. Open the extension and retry.',
  switch:
    'Your wallet did not confirm switching to Arbitrum. Open the extension to approve it, then retry.',
  switchPending:
    'A switch to Arbitrum is already waiting in your wallet. Open the extension to approve or reject it.',
  add: 'Your wallet did not confirm adding Arbitrum. Open the extension to approve it, then retry.',
  account:
    'Your wallet did not share your account. Open the extension and retry.',
} as const;

/**
 * One wallet step, bounded like connectWallet: a wallet that never answers
 * (prompt hidden in the extension, side panel closed) fails after
 * WALLET_CONNECT_TIMEOUT_MS with `waiting`, so the caller leaves its
 * "Connecting…" state instead of spinning forever. A request the wallet
 * already holds (-32002) fails at once with `pending`.
 */
const walletStep = async <T>(
  step: () => Promise<T>,
  waiting: string,
  pending: string = waiting
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(waiting)),
      WALLET_CONNECT_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([step(), timeout]);
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === REQUEST_ALREADY_PENDING) {
      throw new Error(pending);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Put the wallet on Arbitrum, then hand back a signer built AFTER the switch.
 *
 * The Hyperliquid SDK reads the chain from the signer's ethers provider. An
 * ethers `BrowserProvider` created before the wallet changed network refuses
 * every later call ("network changed"), which the SDK reports as "Failed to
 * get chain ID from wallet" — so the first attempt from any other chain
 * failed and only the retry, already on Arbitrum, went through.
 *
 * Every wallet request here is bounded (see walletStep).
 */
export const signerOnArbitrum = async (
  wallet: Eip1193Provider
): Promise<ethers.Signer> => {
  const current = `${await walletStep(
    () => wallet.request({ method: 'eth_chainId' }),
    ARBITRUM_STEP_ERRORS.chainId
  )}`;
  if (current.toLowerCase() !== ARBITRUM_MAINNET_CHAIN_ID) {
    try {
      await walletStep(
        () =>
          wallet.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: ARBITRUM_MAINNET_CHAIN_ID }],
          }),
        ARBITRUM_STEP_ERRORS.switch,
        ARBITRUM_STEP_ERRORS.switchPending
      );
    } catch (e) {
      // 4902: the wallet does not know the chain yet — adding it switches.
      if ((e as { code?: number })?.code !== 4902) throw e;
      await walletStep(
        () =>
          wallet.request({
            method: 'wallet_addEthereumChain',
            params: [ARBITRUM_MAINNET_PARAMS],
          }),
        ARBITRUM_STEP_ERRORS.add
      );
    }
  }
  return walletStep(
    () => new ethers.BrowserProvider(wallet).getSigner(),
    ARBITRUM_STEP_ERRORS.account
  );
};

/**
 * Generate a new agent and have the wallet approve it — the one signature a
 * renewal needs. The builder-fee approval belongs to the wallet, not to the
 * agent, so a renewal never asks for it again.
 */
export const approveHyperliquidAgent = async (
  signer: ethers.Signer,
  /** Pass one in to show its address before the wallet asks to sign. */
  agent: { address: string; privateKey: string } = generateAgentWallet()
): Promise<
  | { success: true; agentAddress: string; agentPrivateKey: string }
  | { success: false; error: string; details: string }
> => {
  try {
    await exchangeClientFor(signer).approveAgent({
      agentAddress: agent.address as Hex,
      agentName: `${GAINIUM_AGENT_NAME} valid_until ${
        +new Date() + AGENT_VALIDITY_DAYS * 24 * 60 * 60 * 1000
      }`,
    });
  } catch (e) {
    return approvalError('Failed to approve agent', e);
  }
  return {
    success: true,
    agentAddress: agent.address,
    agentPrivateKey: agent.privateKey,
  };
};

/**
 * Complete Hyperliquid setup flow:
 * 1. Generate agent wallet
 * 2. Approve agent using the Hyperliquid SDK
 * 3. Optionally approve builder fee
 *
 * @param signer - The ethers Signer from the main wallet
 * @param useApproveBuilderFees - Whether to approve builder fees
 * @returns The agent wallet credentials and status
 */
/**
 * Venue side of connecting: (free plan) the builder fee, THEN the agent.
 * Approving a Gainium agent replaces the one every other connection of the
 * account holds, so it is the last step that can fail — once it succeeds
 * the caller always gets the new key and moves those connections to it. A
 * refused or cancelled builder approval touches no agent.
 */
export const completeHyperliquidSetup = async (
  signer: ethers.Signer,
  useApproveBuilderFees = false,
  // Injected in tests; the real steps by default.
  steps: {
    approveAgent: (
      s: ethers.Signer
    ) => ReturnType<typeof approveHyperliquidAgent>;
    approveBuilderFee: (
      s: ethers.Signer
    ) => ReturnType<typeof approveHyperliquidBuilderFee>;
  } = {
    approveAgent: (s) => approveHyperliquidAgent(s),
    approveBuilderFee: (s) => approveHyperliquidBuilderFee(s),
  }
): Promise<{
  success: boolean;
  agentAddress?: string;
  agentPrivateKey?: string;
  error?: string;
  details?: string;
}> => {
  try {
    if (useApproveBuilderFees) {
      const fee = await steps.approveBuilderFee(signer);
      if (!fee.success) {
        return fee;
      }
    }

    const approved = await steps.approveAgent(signer);
    if (!approved.success) {
      return approved;
    }

    return {
      success: true,
      agentAddress: approved.agentAddress,
      agentPrivateKey: approved.agentPrivateKey,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      details: error instanceof Error ? error.message : 'Unknown error',
    };
  }
};

/**
 * The builder fee the free plan approves: the larger of our two order fees
 * (0.07% spot; perps carry 0.045%), so one approval covers both legs.
 */
export const HYPERLIQUID_BUILDER_MAX_FEE_RATE = '0.07%';

/**
 * Sign Hyperliquid's `approveBuilderFee` for Gainium's builder address with
 * the main wallet. Used when connecting on the free plan, and on its own to
 * re-approve after the wallet revoked or lowered the approval.
 */
export const approveHyperliquidBuilderFee = async (
  signer: ethers.Signer
): Promise<
  { success: true } | { success: false; error: string; details: string }
> => {
  const maxFeeRate = HYPERLIQUID_BUILDER_MAX_FEE_RATE;
  try {
    const exchClient = exchangeClientFor(signer);
    // A failed lookup once fell through as success: setup reported done
    // without ever approving the fee, and the backend then refused the
    // connection for a missing approval the user was never asked to give.
    const builderAddress = await fetchBuilderAddress(ExchangeEnum.hyperliquid);
    // Never fall through as success: the caller submits the connection
    // straight after this returns, and the backend rejects any free-plan
    // Hyperliquid account whose builder fee is unapproved. Failing here is
    // what turns that into something the user can act on.
    if (!builderAddress) {
      return {
        success: false,
        error: 'Could not load the Gainium builder address',
        details:
          'Gainium could not reach its server to look up the builder ' +
          'address needed to approve builder fees, so the approval was ' +
          'not requested. Please try again in a moment.',
      };
    }
    try {
      await exchClient.approveBuilderFee({
        maxFeeRate,
        builder: builderAddress as Hex,
      });
    } catch (builderError: unknown) {
      const err = builderError as { response?: { response?: unknown } };
      return {
        success: false,
        error: 'Failed to approve builder fee',
        details:
          err?.response?.response?.toString() || `${builderError}`,
      };
    }
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      details: error instanceof Error ? error.message : 'Unknown error',
    };
  }
};
