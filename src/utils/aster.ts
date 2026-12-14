import { Wallet, ZeroAddress } from 'ethers';
import { ExchangeEnum } from '@/types/exchange.types';
import { fetchBuilderAddress } from '@/utils/brokerCodes';

/**
 * Aster spot and perpetuals: the Web3 connect flow.
 *
 * A connection stores the user's main WALLET as `key` and the private key of
 * an AGENT (API wallet) that the wallet approved as `secret`. The agent is
 * generated here, in the browser, and always gets spot AND perps permission,
 * so one agent serves both legs. On the free plan the wallet also approves
 * Gainium's builder on both markets: the perps builder on its own
 * signature, then the agent with the spot builder bundled into the same
 * `approveAgent`. Everything goes straight from the browser to Aster (both
 * hosts answer CORS for any origin), as Hyperliquid's SDK does.
 *
 * `approveAgent` is not atomic: a refused builder part can still create the
 * agent. So success is never read from the HTTP status: the new agent reads
 * back the agent list and both builder lists, and a builder that is still
 * missing gets one separate approval.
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

/** The spot builder fee our spot orders carry on mainnet (0.07%). */
export const ASTER_SPOT_BUILDER_MAX_FEE_RATE = '0.0007';

/** Testnet refuses any spot builder approval above 0.01%. */
export const ASTER_SPOT_BUILDER_MAX_FEE_RATE_TESTNET = '0.0001';

export type AsterMarket = 'spot' | 'perps';

export const ASTER_BUILDER_NAME = 'Gainium';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Testnet iff `VITE_ASTER_ENV=demo`, as the connector's `ASTERENV=demo`. */
export const isAsterTestnet = (
  env: string | undefined = import.meta.env['VITE_ASTER_ENV']
): boolean => env === 'demo';

export const asterRestHost = (testnet = isAsterTestnet()): string =>
  testnet ? 'https://fapi.asterdex-testnet.com' : 'https://fapi.asterdex.com';

export const asterSpotRestHost = (testnet = isAsterTestnet()): string =>
  testnet ? 'https://sapi.asterdex-testnet.com' : 'https://sapi.asterdex.com';

export const asterChainName = (testnet = isAsterTestnet()) =>
  testnet ? 'Testnet' : 'Mainnet';

/** The builder-fee cap approved on `market`, as Aster's fraction string. */
export const asterBuilderMaxFeeRate = (
  market: AsterMarket,
  testnet = isAsterTestnet()
): string =>
  market === 'perps'
    ? ASTER_BUILDER_MAX_FEE_RATE
    : testnet
      ? ASTER_SPOT_BUILDER_MAX_FEE_RATE_TESTNET
      : ASTER_SPOT_BUILDER_MAX_FEE_RATE;

/** Chain id of the domain agent-signed (business) calls are signed under. */
export const asterMessageChainId = (testnet = isAsterTestnet()): number =>
  testnet ? 714 : 1666;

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
  /** Aster does not list the new agent. */
  | 'agentMissing'
  /** Aster lists the new agent without spot or perps permission. */
  | 'agentLimited'
  /** A market's builder approval is still missing after its own prompt. */
  | 'builderMissing'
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
  agentMissing: 'Aster did not confirm the new API wallet. Please try again.',
  agentLimited:
    'Aster registered the new API wallet without spot and futures trading permission. Connect again to approve a new one.',
  builderMissing: '',
};

/** The failure when a market's builder approval is still not on Aster. */
export const asterBuilderMissing = (
  markets: AsterMarket[],
  readError?: string
): AsterSetupFailure => {
  const names = markets.map((m) => (m === 'spot' ? 'spot' : 'futures'));
  const details = `Aster does not show your builder fee approval for ${names.join(
    ' and '
  )}${readError ? ` (${readError})` : ''}. Your API wallet is approved: connect again to approve the missing fee.`;
  return { success: false, kind: 'builderMissing', error: details, details };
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
  if (
    /has no ASTER balance|ASTER balance less than|not registered in Aster|exceed max builder fee rate/i.test(
      raw
    )
  ) {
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
  const id = typeof raw === 'number' ? raw : parseInt(`${raw ?? ''}`, 16);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Your wallet did not report its network.');
  }
  return id;
};

type SignedAster = { params: AsterParams; signature: string; chainId: number };

/** Sign one management call with the wallet, on the wallet's current chain. */
const signAster = async (
  wallet: AsterWalletProvider,
  user: string,
  primaryType: AsterPrimaryType,
  base: AsterParams,
  opts: { testnet?: boolean; nonce?: number } = {}
): Promise<SignedAster> => {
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
  return { params, signature, chainId };
};

/** Where a management call goes: the agent and perps builder on fapi, the spot builder on sapi. */
const managementUrl = (
  primaryType: AsterPrimaryType,
  market: AsterMarket,
  testnet: boolean
): string =>
  primaryType === 'ApproveAgent'
    ? `${asterRestHost(testnet)}/fapi/v3/approveAgent`
    : market === 'spot'
      ? `${asterSpotRestHost(testnet)}/api/v3/approveBuilder`
      : `${asterRestHost(testnet)}/fapi/v3/approveBuilder`;

const refusalReason = (text: string, status: number): string => {
  let reason = text;
  try {
    const body = JSON.parse(text) as {
      error?: string;
      msg?: string;
      code?: number;
    };
    reason =
      body.error ??
      (body.code !== undefined ? `${body.code} ${body.msg ?? ''}` : text);
  } catch {
    // not JSON: keep the text
  }
  return reason || `Aster answered HTTP ${status}`;
};

/**
 * Send a signed management call. Resolves with Aster's verdict; throws only
 * when Aster could not be reached.
 *
 * Success is exactly HTTP 200 with `{"code":200,"msg":"success"}` on fapi;
 * the spot host answers its `approveBuilder` with an empty 200 body.
 * Refusals come as `{"error": "…"}` or `{"code": -nnnn, "msg": "…"}`.
 * Anything else (a proxy page, an unknown shape) is not proof of approval.
 */
const sendAster = async (
  signed: SignedAster,
  url: string,
  spot: boolean,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true } | { ok: false; reason: string }> => {
  const res = await fetchImpl(
    `${url}?${asterQueryString(signed.params, signed.signature, signed.chainId)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );
  const text = await res.text();
  if (
    res.status === 200 &&
    (isAsterSuccessBody(text) || (spot && text.trim() === ''))
  ) {
    return { ok: true };
  }
  return { ok: false, reason: refusalReason(text, res.status) };
};

/**
 * Sign one management call with the wallet, on the wallet's current chain,
 * and send it to Aster. Resolves when Aster accepted it. `market: 'spot'`
 * sends an `ApproveBuilder` to the spot host.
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
    market?: AsterMarket;
  } = {}
): Promise<void> => {
  const testnet = opts.testnet ?? isAsterTestnet();
  const market = opts.market ?? 'perps';
  const signed = await signAster(wallet, user, primaryType, base, opts);
  const answer = await sendAster(
    signed,
    managementUrl(primaryType, market, testnet),
    primaryType === 'ApproveBuilder' && market === 'spot',
    opts.fetchImpl
  );
  if (!answer.ok) throw new Error(answer.reason);
};

/** The EIP-712 signature of an agent-signed call's query string. */
export const signAsterAgentMessage = (
  agentPrivateKey: string,
  msg: string,
  testnet = isAsterTestnet()
): Promise<string> =>
  new Wallet(agentPrivateKey).signTypedData(
    {
      name: 'AsterSignTransaction',
      version: '1',
      chainId: asterMessageChainId(testnet),
      verifyingContract: ZeroAddress,
    },
    { Message: [{ name: 'msg', type: 'string' }] },
    { msg }
  );

export type AsterAgentKey = { address: string; privateKey: string };

/** A signed GET as the agent; resolves with the parsed body, throws Aster's reason. */
const agentGet = async (
  url: string,
  user: string,
  agent: AsterAgentKey,
  opts: { testnet?: boolean; fetchImpl?: typeof fetch }
): Promise<unknown> => {
  const testnet = opts.testnet ?? isAsterTestnet();
  const query = `user=${user}&signer=${agent.address}&nonce=${asterNonce()}`;
  const signature = await signAsterAgentMessage(
    agent.privateKey,
    query,
    testnet
  );
  const res = await (opts.fetchImpl ?? fetch)(
    `${url}?${query}&signature=${signature}`,
    { method: 'GET' }
  );
  const text = await res.text();
  if (res.status === 200) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      // fall through: not a reading
    }
  }
  throw new Error(refusalReason(text, res.status));
};

/** What the wallet has on Aster for this agent and Gainium's builder. */
export type AsterApprovals = {
  /**
   * `ok`: listed with spot and perps permission. `limited`: listed without
   * one of them. `missing`: not listed, or Aster does not know the signer.
   */
  agent: 'ok' | 'limited' | 'missing';
  /** The approved max fee rate for our builder, null when not approved or unreadable. */
  perpsBuilder: number | null;
  spotBuilder: number | null;
  /** Why a builder list could not be read, if it could not. */
  readError?: string;
};

const sameAddress = (a: unknown, b: string) =>
  typeof a === 'string' && a.toLowerCase() === b.toLowerCase();

const builderRate = (list: unknown, builder: string): number | null => {
  if (!Array.isArray(list)) return null;
  const row = (
    list as { builderAddress?: unknown; maxFeeRate?: unknown }[]
  ).find((r) => sameAddress(r?.builderAddress, builder));
  const rate = Number(row?.maxFeeRate);
  return row && Number.isFinite(rate) ? rate : null;
};

/**
 * Read back, as the new agent, whether Aster lists it (with both
 * permissions) and, when `builder` is given, the builder approvals on both
 * markets. Throws when the agent list itself cannot be read for any reason
 * other than Aster not knowing the agent.
 */
export const readAsterApprovals = async (
  user: string,
  agent: AsterAgentKey,
  builder: string | undefined,
  opts: { testnet?: boolean; fetchImpl?: typeof fetch } = {}
): Promise<AsterApprovals> => {
  const testnet = opts.testnet ?? isAsterTestnet();
  let agents: unknown;
  try {
    agents = await agentGet(
      `${asterRestHost(testnet)}/fapi/v3/agent`,
      user,
      agent,
      opts
    );
  } catch (e) {
    if (/no agent found/i.test(e instanceof Error ? e.message : String(e))) {
      return { agent: 'missing', perpsBuilder: null, spotBuilder: null };
    }
    throw e;
  }
  const row = Array.isArray(agents)
    ? (
        agents as {
          agentAddress?: unknown;
          canSpotTrade?: unknown;
          canPerpTrade?: unknown;
        }[]
      ).find((a) => sameAddress(a?.agentAddress, agent.address))
    : undefined;
  const state: AsterApprovals['agent'] = !row
    ? 'missing'
    : row.canSpotTrade === true && row.canPerpTrade === true
      ? 'ok'
      : 'limited';
  if (!builder || state === 'missing') {
    return { agent: state, perpsBuilder: null, spotBuilder: null };
  }
  let readError: string | undefined;
  const read = (url: string) =>
    agentGet(url, user, agent, opts).then(
      (list) => builderRate(list, builder),
      (e: unknown) => {
        readError = e instanceof Error ? e.message : String(e);
        return null;
      }
    );
  const [perpsBuilder, spotBuilder] = await Promise.all([
    read(`${asterRestHost(testnet)}/fapi/v3/builder`),
    read(`${asterSpotRestHost(testnet)}/api/v3/builder`),
  ]);
  return {
    agent: state,
    perpsBuilder,
    spotBuilder,
    ...(readError ? { readError } : {}),
  };
};

/** Approved at least `cap`? (Aster echoes the rate as a JSON number.) */
const covers = (approved: number | null, cap: string) =>
  approved !== null && approved + 1e-12 >= Number(cap);

export type AsterApprovalCheck =
  | { next: 'done' }
  /** Approve these builders separately, then read back again. */
  | { next: 'approveBuilders'; markets: AsterMarket[] }
  | { next: 'fail'; reason: 'agentMissing' | 'agentLimited' };

/**
 * What a read-back means for the connect flow. `required`: the markets whose
 * builder approval this connection needs (none on the paid plan). Pure.
 */
export const checkAsterApprovals = (
  a: AsterApprovals,
  required: readonly AsterMarket[],
  testnet = isAsterTestnet()
): AsterApprovalCheck => {
  if (a.agent === 'missing') return { next: 'fail', reason: 'agentMissing' };
  if (a.agent === 'limited') return { next: 'fail', reason: 'agentLimited' };
  const markets: AsterMarket[] = [];
  if (
    required.includes('perps') &&
    !covers(a.perpsBuilder, asterBuilderMaxFeeRate('perps', testnet))
  ) {
    markets.push('perps');
  }
  if (
    required.includes('spot') &&
    !covers(a.spotBuilder, asterBuilderMaxFeeRate('spot', testnet))
  ) {
    markets.push('spot');
  }
  return markets.length
    ? { next: 'approveBuilders', markets }
    : { next: 'done' };
};

export const generateAsterAgent = (): {
  address: string;
  privateKey: string;
} => {
  const w = Wallet.createRandom();
  return { address: w.address, privateKey: w.privateKey };
};

/**
 * The `approveAgent` parameters, in signing order: spot and perps trading,
 * no withdrawals, valid {@link ASTER_AGENT_VALIDITY_DAYS} days; with
 * `spotBuilder`, Gainium's spot builder is approved in the same signature
 * (`maxSpotFeeRate` is its own cap, required by Aster).
 */
export const asterAgentParams = (
  agentAddress: string,
  expiresAt: number,
  spotBuilder?: { builder: string; maxFeeRate: string }
): AsterParams => ({
  agentName: ASTER_AGENT_NAME,
  agentAddress,
  expired: expiresAt,
  canSpotTrade: true,
  canPerpTrade: true,
  canWithdraw: false,
  ...(spotBuilder
    ? {
        spotBuilder: spotBuilder.builder,
        maxSpotFeeRate: spotBuilder.maxFeeRate,
        spotBuilderName: ASTER_BUILDER_NAME,
      }
    : {}),
});

/**
 * Approve a new Gainium agent with spot and perps permission and no
 * withdrawals. Approving under the same name replaces the wallet's previous
 * Gainium agent (used by the renewal; builder approvals stay as they are).
 */
export const approveAsterAgent = async (
  wallet: AsterWalletProvider,
  user: string,
  /** Pass one in to show its address before the wallet asks to sign. */
  agent: AsterAgentKey = generateAsterAgent(),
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
      asterAgentParams(agent.address, expiresAt),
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

const builderUnknown = (): AsterSetupFailure => ({
  success: false,
  kind: 'builderUnknown',
  error: MESSAGES.builderUnknown,
  details: MESSAGES.builderUnknown,
});

/**
 * Approve Gainium's builder fee on one market, capped at the fee that
 * market's orders carry ({@link asterBuilderMaxFeeRate}). The builder address
 * (one for both markets) comes from main-app's `/broker-codes` (row
 * `asterUsdm`) unless given.
 */
export const approveAsterBuilder = async (
  wallet: AsterWalletProvider,
  user: string,
  opts: {
    builder?: string;
    market?: AsterMarket;
    testnet?: boolean;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<{ success: true } | AsterSetupFailure> => {
  const market = opts.market ?? 'perps';
  const builder =
    opts.builder ??
    (await fetchBuilderAddress(ExchangeEnum.asterUsdm, opts.fetchImpl));
  if (!isEvmAddress(builder)) return builderUnknown();
  try {
    await signAndSubmitAster(
      wallet,
      user,
      'ApproveBuilder',
      {
        builder,
        maxFeeRate: asterBuilderMaxFeeRate(market, opts.testnet),
        builderName: ASTER_BUILDER_NAME,
      },
      { ...opts, market }
    );
  } catch (e) {
    return classifyAsterError(e, user);
  }
  return { success: true };
};

/**
 * Re-approve the builder fee on `markets` (both by default: two wallet
 * prompts), perps first so a spot refusal never blocks the perps approval.
 */
export const approveAsterBuilders = async (
  wallet: AsterWalletProvider,
  user: string,
  opts: {
    builder?: string;
    markets?: readonly AsterMarket[];
    testnet?: boolean;
    fetchImpl?: typeof fetch;
    onStep?: (market: AsterMarket) => void;
  } = {}
): Promise<{ success: true } | AsterSetupFailure> => {
  const builder =
    opts.builder ??
    (await fetchBuilderAddress(ExchangeEnum.asterUsdm, opts.fetchImpl));
  if (!isEvmAddress(builder)) return builderUnknown();
  const wanted = opts.markets ?? ['perps', 'spot'];
  for (const market of (['perps', 'spot'] as const).filter((m) =>
    wanted.includes(m)
  )) {
    opts.onStep?.(market);
    const r = await approveAsterBuilder(wallet, user, {
      ...opts,
      builder,
      market,
    });
    if (!r.success) return r;
  }
  return { success: true };
};

export type AsterSetupStep = 'builder' | 'agent' | 'checking' | 'spotBuilder';

const agentFailure = (
  reason: 'agentMissing' | 'agentLimited'
): AsterSetupFailure => ({
  success: false,
  kind: reason,
  error: MESSAGES[reason],
  details: MESSAGES[reason],
});

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * With the agent approved: read back both builder approvals and approve
 * each missing one on its own prompt, then read back once more. Used right
 * after the agent approval and, on a retry, with a kept agent key.
 */
export const ensureAsterBuilders = async (
  wallet: AsterWalletProvider,
  user: string,
  agent: AsterAgentKey,
  opts: {
    builder?: string;
    testnet?: boolean;
    fetchImpl?: typeof fetch;
    onStep?: (step: AsterSetupStep) => void;
    /** A read-back taken just before, to save one round. */
    initial?: AsterApprovals;
    /** The markets whose builder approval is needed; both by default. */
    markets?: readonly AsterMarket[];
  } = {}
): Promise<{ success: true } | AsterSetupFailure> => {
  const testnet = opts.testnet ?? isAsterTestnet();
  const required = opts.markets ?? (['perps', 'spot'] as const);
  try {
    const builder =
      opts.builder ??
      (await fetchBuilderAddress(ExchangeEnum.asterUsdm, opts.fetchImpl));
    if (!isEvmAddress(builder)) return builderUnknown();
    const first =
      opts.initial ??
      (await readAsterApprovals(user, agent, builder, { ...opts, testnet }));
    const check = checkAsterApprovals(first, required, testnet);
    if (check.next === 'fail') return agentFailure(check.reason);
    if (check.next === 'done') return { success: true };
    for (const market of check.markets) {
      opts.onStep?.(market === 'spot' ? 'spotBuilder' : 'builder');
      const r = await approveAsterBuilder(wallet, user, {
        ...opts,
        testnet,
        builder,
        market,
      });
      if (!r.success) return r;
    }
    opts.onStep?.('checking');
    const after = await readAsterApprovals(user, agent, builder, {
      ...opts,
      testnet,
    });
    const again = checkAsterApprovals(after, required, testnet);
    if (again.next === 'done') return { success: true };
    if (again.next === 'fail') return agentFailure(again.reason);
    return asterBuilderMissing(again.markets, after.readError);
  } catch (e) {
    return classifyAsterError(e, user);
  }
};

/**
 * The whole connect flow's venue side.
 *
 * Free plan (two wallet prompts, a third only as a fallback):
 *  1. the perps builder fee, on its own signature: a refusal or a cancelled
 *     prompt there touches no agent, so every connection keeps working;
 *  2. the agent (always spot + perps) with, when the connection has a spot
 *     leg (`spotLeg`), the spot builder bundled in;
 *  3. read back, as the new agent, the agent list and the builder lists the
 *     connection needs; a builder still missing gets one separate approval,
 *     then a re-read.
 * A perps-only connection never bundles nor requires the spot builder: its
 * spot approval is asked for when a spot leg is added.
 * Paid plan: the agent only (one prompt), read back the same way.
 *
 * Approving a Gainium agent replaces the one every other Aster connection
 * of the wallet holds. `approveAgent` is not atomic, so once Aster lists the
 * new agent the failure still carries its key (`agentPrivateKey`): the
 * caller must move those connections to it, and can retry the builders
 * alone with {@link ensureAsterBuilders}.
 */
export const completeAsterSetup = async (
  wallet: AsterWalletProvider,
  user: string,
  useBuilderFee: boolean,
  opts: {
    testnet?: boolean;
    fetchImpl?: typeof fetch;
    onStep?: (step: AsterSetupStep) => void;
    /** The agent to approve; a fresh one by default. */
    agent?: AsterAgentKey;
    now?: number;
    /** The connection has a spot leg: bundle and require the spot builder. */
    spotLeg?: boolean;
    /** Wait before re-reading an agent Aster accepted but does not list yet. */
    recheckDelayMs?: number;
  } = {}
): Promise<
  | { success: true; agentAddress: string; agentPrivateKey: string }
  | (AsterSetupFailure & { agentAddress?: string; agentPrivateKey?: string })
> => {
  const testnet = opts.testnet ?? isAsterTestnet();
  const agent = opts.agent ?? generateAsterAgent();
  const key = {
    agentAddress: agent.address,
    agentPrivateKey: agent.privateKey,
  };
  const spotLeg = opts.spotLeg ?? true;
  const required: AsterMarket[] = useBuilderFee
    ? spotLeg
      ? ['perps', 'spot']
      : ['perps']
    : [];
  let builder: string | undefined;
  try {
    if (useBuilderFee) {
      builder = await fetchBuilderAddress(
        ExchangeEnum.asterUsdm,
        opts.fetchImpl
      );
      if (!isEvmAddress(builder)) throw new AsterStepError(builderUnknown());
      opts.onStep?.('builder');
      const fee = await approveAsterBuilder(wallet, user, {
        ...opts,
        testnet,
        builder,
        market: 'perps',
      });
      if (!fee.success) throw new AsterStepError(fee);
    }
    opts.onStep?.('agent');
    const expiresAt =
      (opts.now ?? Date.now()) + ASTER_AGENT_VALIDITY_DAYS * DAY_MS;
    const signed = await signAster(
      wallet,
      user,
      'ApproveAgent',
      asterAgentParams(
        agent.address,
        expiresAt,
        builder && spotLeg
          ? { builder, maxFeeRate: asterBuilderMaxFeeRate('spot', testnet) }
          : undefined
      ),
      { testnet }
    );
    // Signed: from here Aster may have created the agent whatever it
    // answers, so the answer is only used to explain a missing agent.
    let answer: { ok: true } | { ok: false; reason: string };
    try {
      answer = await sendAster(
        signed,
        managementUrl('ApproveAgent', 'perps', testnet),
        false,
        opts.fetchImpl
      );
    } catch (e) {
      answer = {
        ok: false,
        reason: e instanceof Error ? e.message : String(e),
      };
    }
    opts.onStep?.('checking');
    const read = () =>
      readAsterApprovals(user, agent, builder, { ...opts, testnet });
    let approvals: AsterApprovals;
    try {
      approvals = await read();
      // Accepted but not listed yet: give Aster a moment before concluding.
      if (answer.ok && approvals.agent === 'missing') {
        await sleep(opts.recheckDelayMs ?? 1500);
        approvals = await read();
      }
    } catch (e) {
      // The agent list could not be read. Aster's own answer decides
      // whether the agent exists; builders cannot be confirmed without it.
      if (!answer.ok)
        throw new AsterStepError(classifyAsterError(answer.reason, user));
      if (!builder) return { success: true, ...key };
      return { ...classifyAsterError(e, user), ...key };
    }
    const check = checkAsterApprovals(approvals, required, testnet);
    if (check.next === 'fail' && check.reason === 'agentLimited') {
      // The agent exists under Gainium's name, so it already replaced the
      // wallet's previous one: the key goes back so the other connections
      // move to it.
      return { ...agentFailure('agentLimited'), ...key };
    }
    if (check.next === 'fail') {
      throw new AsterStepError(
        !answer.ok
          ? classifyAsterError(answer.reason, user)
          : agentFailure('agentMissing')
      );
    }
    if (check.next === 'approveBuilders') {
      const fees = await ensureAsterBuilders(wallet, user, agent, {
        ...opts,
        testnet,
        builder,
        initial: approvals,
        markets: required,
      });
      if (!fees.success) return { ...fees, ...key };
    }
    return { success: true, ...key };
  } catch (e) {
    return e instanceof AsterStepError
      ? e.failure
      : classifyAsterError(e, user);
  }
};
