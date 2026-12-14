import {
  ExchangeEnum,
  type ExchangeInUser,
  type HyperliquidAgentInfo,
} from "@/types/exchange.types";

/**
 * API-wallet (agent) renewal on the Web3 agent venues — Hyperliquid (spec
 * 292) and Aster (spec 431): which connections need it, and which ones a
 * renewal has to update together. Pure, so it is unit-tested on its own.
 *
 * Both venues work the same way: the connection stores the user's wallet as
 * `key` and the private key of an agent the wallet approved as `secret`; the
 * agent expires, and approving a new agent under Gainium's name replaces the
 * one every other connection of that wallet holds. Hyperliquid's reading is
 * stored as `hlAgent`, Aster's (and any later venue's) as `agent`.
 */

const DAY = 24 * 60 * 60 * 1000;

/** Show the "expires soon" chip this many days ahead. */
export const RENEW_WARNING_DAYS = 14;

const LIVE_HYPERLIQUID: string[] = [
  ExchangeEnum.hyperliquid,
  ExchangeEnum.hyperliquidLinear,
];

export const isLiveHyperliquid = (provider?: string | null): boolean =>
  !!provider && LIVE_HYPERLIQUID.includes(provider);

const LIVE_ASTER: string[] = [ExchangeEnum.aster, ExchangeEnum.asterUsdm];

export const isLiveAster = (provider?: string | null): boolean =>
  !!provider && LIVE_ASTER.includes(provider);

export type AgentVenueId = "hyperliquid" | "aster";

/** The Web3 agent venue a live connection is on; null for anything else. */
export const agentVenueOf = (provider?: string | null): AgentVenueId | null =>
  isLiveHyperliquid(provider)
    ? "hyperliquid"
    : isLiveAster(provider)
      ? "aster"
      : null;

export const isLiveAgentVenue = (provider?: string | null): boolean =>
  agentVenueOf(provider) !== null;

/** "Hyperliquid" / "Aster", as users read it. */
export const agentVenueName = (venue: AgentVenueId): string =>
  venue === "aster" ? "Aster" : "Hyperliquid";

/** The stored agent reading of a connection, whichever field its venue uses. */
export const agentInfoOf = (
  e:
    | {
        provider?: string | null;
        hlAgent?: HyperliquidAgentInfo | null;
        agent?: HyperliquidAgentInfo | null;
      }
    | null
    | undefined,
): HyperliquidAgentInfo | null | undefined => {
  const venue = agentVenueOf(e?.provider);
  if (venue === "hyperliquid") return e?.hlAgent;
  if (venue === "aster") return e?.agent;
  return null;
};

const norm = (v?: string | null) => `${v ?? ""}`.trim().toLowerCase();

export type AgentRenewal =
  /** Hyperliquid confirms the API wallet is no longer approved. */
  | { status: "gone" }
  | { status: "expired"; expiresAt: number }
  | { status: "expiring"; expiresAt: number; daysLeft: number }
  | { status: "ok" };

/** Is this connection's agent expired, about to expire, or fine? */
export const agentRenewal = (
  agent: HyperliquidAgentInfo | null | undefined,
  now: number,
): AgentRenewal => {
  if (agent?.state === "gone") {
    return { status: "gone" };
  }
  const expiresAt = agent?.expiresAt;
  if (typeof expiresAt !== "number") {
    return { status: "ok" };
  }
  if (agent?.state === "expired" || expiresAt <= now) {
    return { status: "expired", expiresAt };
  }
  const daysLeft = Math.ceil((expiresAt - now) / DAY);
  if (agent?.state === "active" && daysLeft <= RENEW_WARNING_DAYS) {
    return { status: "expiring", expiresAt, daysLeft };
  }
  return { status: "ok" };
};

/**
 * True when a live Hyperliquid connection's API wallet has expired, so its
 * stored connection `status` (probed with a read that never uses the agent
 * key) must not be shown as healthy.
 */
export const hyperliquidAgentExpired = (
  connection:
    | { provider?: string | null; hlAgent?: HyperliquidAgentInfo | null }
    | null
    | undefined,
  now: number,
): boolean =>
  isLiveHyperliquid(connection?.provider) &&
  ["expired", "gone"].includes(agentRenewal(connection?.hlAgent, now).status);

/** {@link hyperliquidAgentExpired} for every Web3 agent venue. */
export const agentExpired = (
  connection:
    | {
        provider?: string | null;
        hlAgent?: HyperliquidAgentInfo | null;
        agent?: HyperliquidAgentInfo | null;
      }
    | null
    | undefined,
  now: number,
): boolean =>
  isLiveAgentVenue(connection?.provider) &&
  ["expired", "gone"].includes(
    agentRenewal(agentInfoOf(connection), now).status,
  );

/**
 * The backend's `walletHash`: sha-256 of the lower-cased address, first 32 hex
 * characters. Matches `hlAgent.ownerHash`, so a connected wallet can be
 * recognised as the master of a sub-account connection without the backend
 * ever storing the master's address in clear.
 */
export const hlWalletHash = async (address: string): Promise<string> => {
  const bytes = new TextEncoder().encode(norm(address));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
};

/**
 * Every Gainium approval uses the same agent name, and Hyperliquid keeps one
 * agent per name per approving account — so approving a new agent deregisters
 * the one every OTHER connection approved by the same account holds: the two
 * legs of a "Spot & Futures" connection, and every sub-account of a master
 * (a master approves the agents that trade its sub-accounts). They all have
 * to get the new key.
 *
 * Matched by wallet, or by `ownerHash` (the approving account) when known.
 * A leg on the wallet's own key (`master`) never expires and is left alone.
 * Any other leg is included: if it held a differently named agent that is
 * still valid, it moves to a fresh valid one — which the backend verifies
 * before storing — so including it can never break it.
 */
export const hyperliquidSiblings = (
  wallet: string,
  all: ExchangeInUser[],
  excludeUuid?: string | null,
  ownerHash?: string | null,
): ExchangeInUser[] =>
  agentSiblings("hyperliquid", wallet, all, excludeUuid, ownerHash);

/**
 * {@link hyperliquidSiblings} on any Web3 agent venue: the other live
 * connections of `venue` approved by the same account. Aster names every
 * Gainium agent the same way and replaces it on a new approval (spec 431
 * F9), so its connections on one wallet share the agent exactly like
 * Hyperliquid's.
 */
export const agentSiblings = (
  venue: AgentVenueId,
  wallet: string,
  all: ExchangeInUser[],
  excludeUuid?: string | null,
  ownerHash?: string | null,
): ExchangeInUser[] =>
  all.filter((e) => {
    if (e.uuid === excludeUuid || agentVenueOf(e.provider) !== venue) {
      return false;
    }
    const info = agentInfoOf(e);
    return (
      ((!!wallet && norm(e.key) === norm(wallet)) ||
        (!!ownerHash && info?.ownerHash === ownerHash)) &&
      info?.state !== "master"
    );
  });

/**
 * Resolve `?renew=` to a connection: an exact uuid, or a venue keyword
 * (`hyperliquid`, `aster`) for that venue's connection that needs it most
 * (expired first, then the soonest expiry, then any live connection).
 */
export const findRenewTarget = (
  param: string | null | undefined,
  all: ExchangeInUser[],
  now: number,
): ExchangeInUser | null => {
  if (!param) return null;
  const live = all.filter((e) => isLiveAgentVenue(e.provider));
  const exact = live.find((e) => e.uuid === param);
  if (exact) return exact;
  if (param !== "hyperliquid" && param !== "aster") return null;
  const ranked = live
    .filter((e) => agentVenueOf(e.provider) === param)
    .map((e) => ({ e, r: agentRenewal(agentInfoOf(e), now) }))
    .sort((a, b) => {
      const rank = (x: AgentRenewal) =>
        x.status === "expired" || x.status === "gone"
          ? 0
          : x.status === "expiring"
            ? 1
            : 2;
      const d = rank(a.r) - rank(b.r);
      if (d) return d;
      const ea = "expiresAt" in a.r ? a.r.expiresAt : Infinity;
      const eb = "expiresAt" in b.r ? b.r.expiresAt : Infinity;
      return ea - eb;
    });
  return ranked[0]?.e ?? null;
};

/** Hyperliquid's refusal once an agent has expired or was removed. */
export const isHyperliquidAgentRejection = (message?: string | null) =>
  /user or api wallet\b.*\bdoes not exist/i.test(`${message ?? ""}`);

/** The system notice subType written by the backend expiry sync. */
export const HYPERLIQUID_AGENT_NOTICE_SUBTYPE = "Hyperliquid API wallet";

/**
 * Aster's refusal once the agent has expired or was removed, as the connector
 * words it (`-1000 No agent found`).
 */
export const isAsterAgentRejection = (message?: string | null) =>
  /\bno agent found\b/i.test(`${message ?? ""}`);

/** The Aster expiry sync's notices (expiring, expired, gone). */
export const isAsterAgentNoticeText = (message?: string | null) =>
  /\bAster API wallet\b|\bAster no longer recognises your API wallet\b/.test(
    `${message ?? ""}`,
  );

export const shortAddress = (a?: string | null) => {
  const s = `${a ?? ""}`;
  return s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
};
