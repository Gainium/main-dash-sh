import { Wallet } from 'ethers';
import { ExchangeEnum } from '@/types/exchange.types';
import { fetchBuilderAddress } from '@/utils/brokerCodes';

/**
 * Aster perpetuals: the Web3 connect flow (spec 431 §3.6).
 *
 * A connection stores the user's main WALLET as `key` and the private key of
 * an AGENT (API wallet) that the wallet approved as `secret`. The agent is
 * generated here, in the browser; the wallet signs one EIP-712
 * `approveAgent` for it and, on the free plan, one `approveBuilder` for
 * Gainium's builder address. Both go straight from the browser to Aster
 * (its API answers CORS for any origin), as Hyperliquid's SDK does.
 *
 * Unlike Hyperliquid there is no network switch: Aster accepts a management
 * signature on any chain id, as long as the signed domain's `chainId` and the
 * `signatureChainId` parameter agree (spec 431 F7). So the wallet signs on
 * whatever chain it is on.
 *
 * Typed data, as Aster checks it (and as the P0 probe signed it):
 *  - domain `{ name: 'AsterSignTransaction', version: '1', chainId,
 *    verifyingContract: 0x0 }`;
 *  - the message is the request's parameters in request order, each key with
 *    its first letter capitalised, types inferred from the values: boolean →
 *    `bool`, integer → `uint256`, anything else → `string`;
 *  - the parameters end with `asterChain` ('Mainnet' | 'Testnet'), `user`
 *    (the main wallet) and `nonce` (µs).
 *  The request is the same parameters as a query string, then `signature`
 *  and `signatureChainId`.
 */

/** The name every Gainium agent is approved under. */
export const ASTER_AGENT_NAME = 'Gainium';

/** Aster allows a little over a year (366 d accepted, 400 d refused). */
export const ASTER_AGENT_VALIDITY_DAYS = 360;

/**
 * The builder-fee cap the free plan approves: exactly the fee our perps
 * orders carry (0.045%, as a fraction). Aster refuses an order whose
 * `feeRate` exceeds the approved cap.
 */
export const ASTER_BUILDER_MAX_FEE_RATE = '0.00045';

export const ASTER_BUILDER_NAME = 'Gainium';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Testnet iff `VITE_ASTER_ENV=demo`, as the connector's `ASTERENV=demo`. */
export const isAsterTestnet = (
  env: string | undefined = import.meta.env['VITE_ASTER_ENV']
): boolean => env === 'demo';

export const asterRestHost = (testnet = isAsterTestnet()): string =>
  testnet
    ? 'https://fapi.asterdex-testnet.com'
    : 'https://fapi.asterdex.com';

export const asterChainName = (testnet = isAsterTestnet()) =>
  testnet ? 'Testnet' : 'Mainnet';

/** The EIP-1193 surface of an injected wallet (window.ethereum & co). */
export type AsterWalletProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

export type AsterPrimaryType = 'ApproveAgent' | 'ApproveBuilder';

/** Request parameters, in the order they are signed and sent. */
export type AsterParams = Record<string, string | number | boolean>;

const capitalise = (k: string) => `${k[0]?.toUpperCase() ?? ''}${k.slice(1)}`;

const fieldType = (v: string | number | boolean) =>
  typeof v === 'boolean'
    ? 'bool'
    : typeof v === 'number' && Number.isInteger(v)
      ? 'uint256'
      : 'string';

/** The `eth_signTypedData_v4` payload for an Aster management call. */
export const buildAsterTypedData = (
  primaryType: AsterPrimaryType,
  params: AsterParams,
  chainId: number
) => {
  const message: AsterParams = {};
  const fields: { name: string; type: string }[] = [];
  for (const [k, v] of Object.entries(params)) {
    const name = capitalise(k);
    message[name] = v;
    fields.push({ name, type: fieldType(v) });
  }
  return {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      [primaryType]: fields,
    },
    primaryType,
    domain: {
      name: 'AsterSignTransaction',
      version: '1',
      chainId,
      verifyingContract: '0x0000000000000000000000000000000000000000',
    },
    message,
  };
};

/** The request's query string: the signed parameters, then the signature. */
export const asterQueryString = (
  params: AsterParams,
  signature: string,
  chainId: number
): string =>
  Object.entries({ ...params, signature, signatureChainId: chainId })
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');

const isAsterSuccessBody = (text: string): boolean => {
  try {
    const body = JSON.parse(text) as { code?: unknown; msg?: unknown };
    return body?.code === 200 && body?.msg === 'success';
  } catch {
    return false;
  }
};

/** A 20-byte hex EVM address. */
export const isEvmAddress = (a: unknown): a is string =>
  typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

let lastNonceSecond = 0;
let nonceCounter = 0;

/**
 * µs nonce: whole seconds × 10⁶ plus a counter within the second, so two
 * signatures in the same second (agent, then builder) never share one.
 */
export const asterNonce = (now = Date.now()): number => {
  const s = Math.floor(now / 1000);
  if (s === lastNonceSecond) nonceCounter += 1;
  else {
    lastNonceSecond = s;
    nonceCounter = 0;
  }
  return s * 1_000_000 + nonceCounter;
};

export type AsterSetupErrorKind =
  /** The user declined the signature in the wallet. */
  | 'rejected'
  /** Aster could not match the signature to the wallet. */
  | 'wrongAccount'
  /** Gainium's builder is not ready on Aster: our problem, not the user's. */
  | 'builderSide'
  /** The builder address could not be loaded from Gainium. */
  | 'builderUnknown'
  /** The wallet has never deposited to Aster. */
  | 'deposit'
  /** Aster could not be reached. */
  | 'network'
  | 'other';

export type AsterSetupFailure = {
  success: false;
  kind: AsterSetupErrorKind;
  error: string;
  details: string;
};

const short = (a: string) =>
  a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;

const MESSAGES: Record<Exclude<AsterSetupErrorKind, 'other'>, string> = {
  rejected: 'Signature rejected in your wallet. Nothing was approved.',
  wrongAccount: '',
  builderSide:
    "Gainium's Aster builder account can't accept approvals right now. This is a problem on Gainium's side, not with your wallet. Please try again later.",
  builderUnknown:
    'Gainium could not load its Aster builder address, so the builder fee was not requested. Please try again in a moment.',
  deposit:
    'Deposit to your Aster account first, then connect again. Aster accepts trading only after the first deposit.',
  network: 'Could not reach Aster. Check your connection and try again.',
};

/**
 * Turn anything a step of the flow threw or Aster answered into one message
 * a user can act on. `user` names the wallet in the wrong-account message.
 */
export const classifyAsterError = (
  e: unknown,
  user?: string
): AsterSetupFailure => {
  const err = e as { code?: unknown; message?: unknown } | null;
  const raw =
    typeof e === 'string'
      ? e
      : `${err?.message ?? ''}` ||
        (() => {
          try {
            return JSON.stringify(e);
          } catch {
            return String(e);
          }
        })();
  const fail = (kind: AsterSetupErrorKind, details: string) => ({
    success: false as const,
    kind,
    error: details,
    details,
  });
  if (
    err?.code === 4001 ||
    err?.code === 'ACTION_REJECTED' ||
    /user (rejected|denied|cancel)/i.test(raw)
  ) {
    return fail('rejected', MESSAGES.rejected);
  }
  if (/signature check failed/i.test(raw)) {
    return fail(
      'wrongAccount',
      user
        ? `Aster did not accept the signature for wallet ${short(user)}. Select that account in your wallet and try again.`
        : 'Aster did not accept the signature. Select the wallet you are connecting and try again.'
    );
  }
  if (/has no ASTER balance|not registered in Aster/i.test(raw)) {
    return fail('builderSide', MESSAGES.builderSide);
  }
  if (/-5050|only be used after deposit|deposit to Aster first/i.test(raw)) {
    return fail('deposit', MESSAGES.deposit);
  }
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return fail('network', MESSAGES.network);
  }
  return fail('other', raw || 'Aster refused the request');
};

/** Thrown inside the flow; carries the classified failure. */
class AsterStepError extends Error {
  constructor(readonly failure: AsterSetupFailure) {
    super(failure.details);
  }
}

const chainIdOf = async (wallet: AsterWalletProvider): Promise<number> => {
  const raw = await wallet.request({ method: 'eth_chainId' });
  const id =
    typeof raw === 'number' ? raw : parseInt(`${raw ?? ''}`, 16);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Your wallet did not report its network.');
  }
  return id;
};

/**
 * Sign one management call with the wallet, on the wallet's current chain,
 * and send it to Aster. Resolves when Aster accepted it.
 */
export const signAndSubmitAster = async (
  wallet: AsterWalletProvider,
  user: string,
  primaryType: AsterPrimaryType,
  base: AsterParams,
  opts: {
    testnet?: boolean;
    fetchImpl?: typeof fetch;
    nonce?: number;
  } = {}
): Promise<void> => {
  const testnet = opts.testnet ?? isAsterTestnet();
  const chainId = await chainIdOf(wallet);
  const params: AsterParams = {
    ...base,
    asterChain: asterChainName(testnet),
    user,
    nonce: opts.nonce ?? asterNonce(),
  };
  const typed = buildAsterTypedData(primaryType, params, chainId);
  const signature = `${await wallet.request({
    method: 'eth_signTypedData_v4',
    params: [user, JSON.stringify(typed)],
  })}`;
  const path =
    primaryType === 'ApproveAgent'
      ? '/fapi/v3/approveAgent'
      : '/fapi/v3/approveBuilder';
  const res = await (opts.fetchImpl ?? fetch)(
    `${asterRestHost(testnet)}${path}?${asterQueryString(
      params,
      signature,
      chainId
    )}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );
  const text = await res.text();
  // Success is exactly HTTP 200 with `{"code":200,"msg":"success"}`;
  // refusals come as `{"error": "…"}` or `{"code": -nnnn, "msg": "…"}`.
  // Anything else (an empty body, a proxy page) is not proof of approval.
  if (res.status === 200 && isAsterSuccessBody(text)) return;
  let reason = text;
  try {
    const body = JSON.parse(text) as {
      error?: string;
      msg?: string;
      code?: number;
    };
    reason =
      body.error ?? (body.code !== undefined ? `${body.code} ${body.msg ?? ''}` : text);
  } catch {
    // not JSON: keep the text
  }
  throw new Error(reason || `Aster answered HTTP ${res.status}`);
};

export const generateAsterAgent = (): {
  address: string;
  privateKey: string;
} => {
  const w = Wallet.createRandom();
  return { address: w.address, privateKey: w.privateKey };
};

/**
 * Approve a new Gainium agent: perps trading only, no spot, no withdrawals,
 * valid {@link ASTER_AGENT_VALIDITY_DAYS} days. Approving under the same
 * name replaces the wallet's previous Gainium agent.
 */
export const approveAsterAgent = async (
  wallet: AsterWalletProvider,
  user: string,
  /** Pass one in to show its address before the wallet asks to sign. */
  agent: { address: string; privateKey: string } = generateAsterAgent(),
  opts: { testnet?: boolean; fetchImpl?: typeof fetch; now?: number } = {}
): Promise<
  | {
      success: true;
      agentAddress: string;
      agentPrivateKey: string;
      expiresAt: number;
    }
  | AsterSetupFailure
> => {
  const expiresAt =
    (opts.now ?? Date.now()) + ASTER_AGENT_VALIDITY_DAYS * DAY_MS;
  try {
    await signAndSubmitAster(
      wallet,
      user,
      'ApproveAgent',
      {
        agentName: ASTER_AGENT_NAME,
        agentAddress: agent.address,
        expired: expiresAt,
        canSpotTrade: false,
        canPerpTrade: true,
        canWithdraw: false,
      },
      opts
    );
  } catch (e) {
    return classifyAsterError(e, user);
  }
  return {
    success: true,
    agentAddress: agent.address,
    agentPrivateKey: agent.privateKey,
    expiresAt,
  };
};

/**
 * Approve Gainium's builder fee on the wallet, capped at
 * {@link ASTER_BUILDER_MAX_FEE_RATE}. The builder address comes from
 * main-app's `/broker-codes` (row `asterUsdm`) unless given.
 */
export const approveAsterBuilder = async (
  wallet: AsterWalletProvider,
  user: string,
  opts: {
    builder?: string;
    testnet?: boolean;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<{ success: true } | AsterSetupFailure> => {
  const builder =
    opts.builder ??
    (await fetchBuilderAddress(ExchangeEnum.asterUsdm, opts.fetchImpl));
  if (!isEvmAddress(builder)) {
    return {
      success: false,
      kind: 'builderUnknown',
      error: MESSAGES.builderUnknown,
      details: MESSAGES.builderUnknown,
    };
  }
  try {
    await signAndSubmitAster(
      wallet,
      user,
      'ApproveBuilder',
      {
        builder,
        maxFeeRate: ASTER_BUILDER_MAX_FEE_RATE,
        builderName: ASTER_BUILDER_NAME,
      },
      opts
    );
  } catch (e) {
    return classifyAsterError(e, user);
  }
  return { success: true };
};

/**
 * The whole connect flow's venue side: (free plan) the builder fee, THEN the
 * agent. Approving a Gainium agent replaces the one every other Aster
 * connection of the wallet holds, so it must be the last step that can
 * fail: once it succeeds the caller always gets the new key and can move
 * those connections to it. A lone builder approval touches no agent, so a
 * refusal or a cancelled prompt there leaves every connection working.
 */
export const completeAsterSetup = async (
  wallet: AsterWalletProvider,
  user: string,
  useBuilderFee: boolean,
  opts: {
    testnet?: boolean;
    fetchImpl?: typeof fetch;
    onStep?: (step: 'agent' | 'builder') => void;
    /** The agent to approve; a fresh one by default. */
    agent?: { address: string; privateKey: string };
  } = {}
): Promise<
  | { success: true; agentAddress: string; agentPrivateKey: string }
  | AsterSetupFailure
> => {
  try {
    if (useBuilderFee) {
      const builder = await fetchBuilderAddress(
        ExchangeEnum.asterUsdm,
        opts.fetchImpl
      );
      if (!isEvmAddress(builder)) {
        throw new AsterStepError({
          success: false,
          kind: 'builderUnknown',
          error: MESSAGES.builderUnknown,
          details: MESSAGES.builderUnknown,
        });
      }
      opts.onStep?.('builder');
      const fee = await approveAsterBuilder(wallet, user, {
        ...opts,
        builder,
      });
      if (!fee.success) throw new AsterStepError(fee);
    }
    opts.onStep?.('agent');
    const agent = await approveAsterAgent(
      wallet,
      user,
      opts.agent ?? generateAsterAgent(),
      opts
    );
    if (!agent.success) throw new AsterStepError(agent);
    return {
      success: true,
      agentAddress: agent.agentAddress,
      agentPrivateKey: agent.agentPrivateKey,
    };
  } catch (e) {
    return e instanceof AsterStepError
      ? e.failure
      : classifyAsterError(e, user);
  }
};
