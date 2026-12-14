/**
 * The Gainium side of connecting through a Web3 agent venue (Hyperliquid,
 * Aster), once the venue-side approvals are signed.
 *
 * Approving a new agent under Gainium's name replaces the agent every other
 * connection of the wallet holds — and, when editing, the one the edited
 * connection holds. From that moment those connections only work with the
 * new key, so they are moved to it BEFORE anything else that can fail, and
 * the key is kept when the save of this connection fails so a retry does not
 * need (and does not cause) another replacement.
 */

/** A key whose agent is approved on the venue but not saved everywhere yet. */
export type PendingAgentKey = {
  account: string;
  secret: string;
  /** Whether the builder fee was approved together with it. */
  builder: boolean;
};

export type LegMoveFailure = { uuid: string; name: string; error: string };

export type AgentConnectResult =
  | {
      success: true;
      /** Legs that could not be moved: they need a renewal. */
      failedLegs: LegMoveFailure[];
      /** Kept while any leg still lacks the key. */
      pending?: PendingAgentKey;
    }
  | {
      success: false;
      details: string;
      /** Set when the agent is approved: retry the save with it. */
      pending?: PendingAgentKey;
    };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function runAgentConnect(o: {
  /** The wallet that signs (and owns the agent). */
  account: string;
  /** Whether this connection needs the builder fee approved. */
  wantBuilder: boolean;
  /** A key kept from an earlier attempt, reused instead of signing again. */
  pending?: PendingAgentKey | null;
  /** Sign the venue approvals; the agent approval must be the last step. */
  approve: () => Promise<
    { success: true; secret: string } | { success: false; details: string }
  >;
  /** Other connections sharing the agent, plus the edited one in edit mode. */
  legsToMove: string[];
  moveLegs: (
    uuids: string[],
    secret: string
  ) => Promise<{ failed: LegMoveFailure[] }>;
  /** Save this connection with the key. */
  submit: (secret: string) => Promise<void>;
}): Promise<AgentConnectResult> {
  const reuse =
    !!o.pending &&
    o.pending.account.toLowerCase() === o.account.toLowerCase() &&
    (o.pending.builder || !o.wantBuilder);
  let pending: PendingAgentKey;
  if (reuse && o.pending) {
    pending = o.pending;
  } else {
    const approved = await o.approve();
    if (!approved.success) {
      return { success: false, details: approved.details };
    }
    pending = {
      account: o.account,
      secret: approved.secret,
      builder: o.wantBuilder,
    };
  }

  let failedLegs: LegMoveFailure[] = [];
  if (o.legsToMove.length) {
    try {
      failedLegs = (await o.moveLegs(o.legsToMove, pending.secret)).failed;
    } catch (e) {
      failedLegs = o.legsToMove.map((uuid) => ({
        uuid,
        name: uuid,
        error: message(e),
      }));
    }
  }

  try {
    await o.submit(pending.secret);
  } catch (e) {
    return { success: false, details: message(e), pending };
  }
  return failedLegs.length
    ? { success: true, failedLegs, pending }
    : { success: true, failedLegs };
}
