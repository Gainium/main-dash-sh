import {
  isBotStatusHeld,
  resolveFetchedBotStatus,
} from './botStatusTransitions';
import { consultBotTombstone, isIncomingBotStale } from './staleWriteGuard';

/**
 * What a bot-list response covers. A store may drop a bot it holds only when
 * the response was COMPLETE for a scope that includes that bot — otherwise the
 * bot's absence says nothing (it is on another page, or has a status this
 * query did not ask for).
 */
export interface BotListScope {
  /** Trading context the response was fetched for. */
  paperContext: boolean;
  /** Statuses the query requested. */
  statuses: readonly string[];
  /**
   * The response holds every matching bot (`rows >= total`). A server-capped
   * or paged response is partial and never removes anything.
   */
  complete: boolean;
}

interface MergeableBot {
  _id: string;
  status?: string;
  paperContext?: boolean;
  updated?: string | number | Date;
}

function updatedMs(bot: MergeableBot): number | undefined {
  if (!bot.updated) return undefined;
  const ms = new Date(bot.updated).getTime();
  return Number.isNaN(ms) ? undefined : ms;
}

/** Same context, and a status the response asked for. */
function isInScope(bot: MergeableBot, scope: BotListScope): boolean {
  const inContext =
    typeof bot.paperContext !== 'boolean' ||
    bot.paperContext === scope.paperContext;
  return inContext && (!bot.status || scope.statuses.includes(bot.status));
}

/**
 * Merge a bot-list response into a store record.
 *
 * - Every incoming bot is upserted, except one older than what the store
 *   holds (stale cache replay: the held copy is kept) or one tombstoned by a
 *   recent local delete (stays deleted).
 * - A held bot absent from the response is removed only when `scope` says the
 *   response is complete AND the bot belongs to that scope (same context,
 *   status among the requested ones). That is how a deleted or archived bot
 *   leaves the store without a differently-filtered or partial list wiping
 *   bots it never covered.
 * - With no `scope`, nothing is removed (upsert only).
 * - A bot with a pending (or just-confirmed) Start/Stop keeps its held status
 *   until a response carries the requested one: the API accepts a status
 *   change before the engine acts, so a refetch right after it can still
 *   report the old status.
 *
 * Returns the SAME record object when nothing changed, so a no-op response
 * doesn't wake every subscriber.
 */
export function mergeBotListSnapshot<B extends MergeableBot>(
  existing: Record<string, B>,
  incoming: readonly B[],
  scope?: BotListScope
): Record<string, B> {
  const upserts = new Map<string, B>();
  const removals = new Set<string>();
  const seen = new Set<string>();

  for (const received of incoming) {
    if (!received || !received._id) continue;
    let bot = received;
    seen.add(bot._id);
    const prior = existing[bot._id];
    if (prior && isIncomingBotStale(prior as never, bot as never)) continue;
    if (consultBotTombstone(bot._id, updatedMs(bot)) === 'reject') {
      if (prior) removals.add(bot._id);
      continue;
    }
    const status = resolveFetchedBotStatus(bot._id, bot.status, prior?.status);
    if (status !== bot.status) bot = { ...bot, status };
    if (prior !== bot) upserts.set(bot._id, bot);
  }

  if (scope?.complete) {
    for (const id of Object.keys(existing)) {
      if (seen.has(id)) continue;
      // Its absence may only mean the list predates the pending status.
      if (isBotStatusHeld(id)) continue;
      if (isInScope(existing[id], scope)) removals.add(id);
    }
  }

  if (!upserts.size && !removals.size) return existing;
  const next: Record<string, B> = {};
  for (const [id, bot] of Object.entries(existing)) {
    if (!removals.has(id)) next[id] = upserts.get(id) ?? bot;
  }
  for (const [id, bot] of upserts) {
    if (!(id in next) && !removals.has(id)) next[id] = bot;
  }
  return next;
}

/** Scope helper for a response with `rows` rows and a server `total`. */
export function botListScope(
  paperContext: boolean,
  statuses: readonly string[],
  rows: number,
  total: number | null | undefined
): BotListScope {
  return {
    paperContext,
    statuses,
    complete: typeof total !== 'number' || !Number.isFinite(total) || rows >= total,
  };
}

/**
 * Folds the saved (IndexedDB) copy of a bot store into the live one. The read
 * can finish after the first list response landed, so what is already in
 * memory wins unless the saved copy is strictly newer (another tab wrote it).
 * A saved-only bot is restored unless it was just deleted, or a complete list
 * that landed before the restore covers it and omits it.
 *
 * One instance per store: `noteList` while the store is not hydrated, `merge`
 * from the persist `merge`, `done` once hydration ends.
 */
export function createBotRestore<B extends MergeableBot>() {
  let listsBefore: Array<{ scope: BotListScope; ids: Set<string> }> = [];
  return {
    noteList(bots: readonly B[], scope?: BotListScope): void {
      if (!scope?.complete) return;
      listsBefore.push({ scope, ids: new Set(bots.map((b) => b?._id)) });
    },
    merge(
      saved: Record<string, B> | undefined,
      current: Record<string, B>
    ): Record<string, B> {
      const merged = { ...current };
      for (const [id, bot] of Object.entries(saved ?? {})) {
        const held = current[id];
        const restore = held
          ? isIncomingBotStale(bot as never, held as never)
          : consultBotTombstone(id, updatedMs(bot)) !== 'reject' &&
            !listsBefore.some(
              ({ scope, ids }) => !ids.has(id) && isInScope(bot, scope)
            );
        if (restore) merged[id] = bot;
      }
      return merged;
    },
    done(): void {
      listsBefore = [];
    },
  };
}
