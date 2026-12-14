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
  /**
   * False when the venue lists the agent but it cannot trade (a permission
   * is missing): the other legs moved to it, but a retry approves a new one.
   */
  usable?: boolean;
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
      /** Legs that could not be moved to an approved key. */
      failedLegs?: LegMoveFailure[];
    };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function runAgentConnect(o: {
  /** The wallet that signs (and owns the agent). */
  account: string;
  /** Whether this connection needs the builder fee approved. */
  wantBuilder: boolean;
  /** A key kept from an earlier attempt, reused instead of signing again. */
  pending?: PendingAgentKey | null;
  /**
   * Sign the venue approvals; the agent approval must be the last step that
   * can replace the old agent. A failure that still carries `secret` means
   * the agent IS approved (only a builder fee is missing): the other legs
   * move to it all the same, and the key is kept for a retry.
   */
  approve: () => Promise<
    | { success: true; secret: string }
    | {
        success: false;
        details: string;
        secret?: string;
        /** With `secret`: the agent exists but cannot trade. */
        unusable?: boolean;
      }
  >;
  /**
   * Approve only the builder fees for a kept key whose agent is already
   * approved. Without it a retry approves a whole new agent.
   */
  approveBuilders?: (
    secret: string
  ) => Promise<{ success: true } | { success: false; details: string }>;
  /** Other connections sharing the agent, plus the edited one in edit mode. */
  legsToMove: string[];
  moveLegs: (
    uuids: string[],
    secret: string
  ) => Promise<{ failed: LegMoveFailure[] }>;
  /** Save this connection with the key. */
  submit: (secret: string) => Promise<void>;
}): Promise<AgentConnectResult> {
  const moveLegs = async (secret: string): Promise<LegMoveFailure[]> => {
    if (!o.legsToMove.length) return [];
    try {
      return (await o.moveLegs(o.legsToMove, secret)).failed;
    } catch (e) {
      return o.legsToMove.map((uuid) => ({
        uuid,
        name: uuid,
        error: message(e),
      }));
    }
  };

  const sameAccount =
    !!o.pending &&
    o.pending.usable !== false &&
    o.pending.account.toLowerCase() === o.account.toLowerCase();
  let pending: PendingAgentKey;
  if (sameAccount && o.pending && (o.pending.builder || !o.wantBuilder)) {
    pending = o.pending;
  } else if (sameAccount && o.pending && o.approveBuilders) {
    const fees = await o.approveBuilders(o.pending.secret);
    if (!fees.success) {
      return { success: false, details: fees.details, pending: o.pending };
    }
    pending = { ...o.pending, builder: true };
  } else {
    const approved = await o.approve();
    if (!approved.success) {
      if (!approved.secret) {
        return { success: false, details: approved.details };
      }
      // The agent replaced the one the other legs hold: they move now.
      const kept: PendingAgentKey = {
        account: o.account,
        secret: approved.secret,
        builder: false,
        ...(approved.unusable ? { usable: false } : {}),
      };
      const failedLegs = await moveLegs(kept.secret);
      return {
        success: false,
        details: approved.details,
        pending: kept,
        ...(failedLegs.length ? { failedLegs } : {}),
      };
    }
    pending = {
      account: o.account,
      secret: approved.secret,
      builder: o.wantBuilder,
    };
  }

  const failedLegs = await moveLegs(pending.secret);

  try {
    await o.submit(pending.secret);
  } catch (e) {
    return { success: false, details: message(e), pending };
  }
  return failedLegs.length
    ? { success: true, failedLegs, pending }
    : { success: true, failedLegs };
}
