/**
 * Two spot DCA/combo bots of one user that trade OPPOSITE directions on the
 * same pair of the same exchange account share one wallet balance of the base
 * coin with no reservation, so either bot may be unable to close its deal in
 * full. The backend raises a bot message for this once the save lands; the
 * bot form shows the same warning before Save.
 *
 * `opposingSpotPairs` and `opposingSpotBotWarning` are verbatim ports of the
 * backend's `src/bot/opposingSpotBot.ts` (app-sh core) so the form and the
 * bot message apply one rule and say one thing. Nothing here blocks a save.
 */
import { StrategyEnum } from '@/types'

/** The backend's bot-message subtype for this warning. */
export const opposingSpotBotSubType = 'Opposite-direction bot on the same coins'

/** Another bot of the user, on this account, trading the opposite direction. */
export type OpposingSpotBot = {
  botId: string
  name?: string
  pairs: string[]
  /** Running (open/range/error/monitoring) at the time of the read. */
  running: boolean
}

/** An open deal of the opposite direction on another bot of this account. */
export type OpposingSpotDeal = {
  botId: string
  symbol: string
}

/**
 * The pairs of `pairs` that another bot (`bots`, already filtered to this
 * user, account, opposite direction, not deleted) either runs on or holds an
 * open opposite-direction deal on (`deals`), with the bots responsible. Order
 * follows `pairs`; each pair at most once.
 */
export function opposingSpotPairs(
  pairs: string[],
  bots: OpposingSpotBot[],
  deals: OpposingSpotDeal[],
): { symbol: string; bots: { name?: string; openDeal: boolean }[] }[] {
  const byId = new Map(bots.map((b) => [b.botId, b]))
  const out: { symbol: string; bots: { name?: string; openDeal: boolean }[] }[] =
    []
  for (const symbol of [...new Set(pairs)]) {
    const holders = new Map<string, { name?: string; openDeal: boolean }>()
    for (const d of deals) {
      if (d.symbol !== symbol || !byId.has(d.botId)) {
        continue
      }
      holders.set(d.botId, { name: byId.get(d.botId)?.name, openDeal: true })
    }
    for (const b of bots) {
      if (!b.running || holders.has(b.botId) || !b.pairs.includes(symbol)) {
        continue
      }
      holders.set(b.botId, { name: b.name, openDeal: false })
    }
    if (holders.size) {
      out.push({ symbol, bots: [...holders.values()] })
    }
  }
  return out
}

/** The user-facing warning for one pair. */
export function opposingSpotBotWarning(params: {
  symbol: string
  strategy: StrategyEnum
  bots: { name?: string; openDeal: boolean }[]
}): string {
  const { symbol, strategy, bots } = params
  const other = strategy === StrategyEnum.long ? 'SHORT' : 'LONG'
  const names = bots
    .map(
      (b) =>
        `${b.name ? `"${b.name}"` : 'another bot'}${
          b.openDeal ? ' (open deal)' : ''
        }`,
    )
    .join(', ')
  return `${symbol}: a ${other} spot bot on this exchange account trades the same pair: ${names}. Both bots buy and sell the same coins from one wallet balance, so either bot may be unable to close its deal in full. This bot keeps running; run opposite directions on separate accounts or sub-accounts to avoid it.`
}

const RUNNING_STATUSES = new Set(['open', 'range', 'error', 'monitoring'])

/** The slice of a DCA/combo list bot this check reads. */
export type OpposingSpotListBot = {
  _id: string
  status?: string | null
  exchangeUUID?: string | null
  isDeleted?: boolean | null
  dealsInBot?: { active?: number | null } | null
  settings?: {
    name?: string | null
    pair?: string[] | string | null
    strategy?: string | null
  } | null
}

/**
 * The warnings for the bot being created/edited, from the user's own DCA and
 * combo bot lists (the same filters the backend applies: same account,
 * opposite `settings.strategy`, not deleted, not this bot).
 *
 * The bot list carries an open-deal COUNT per bot, not each deal's symbol, so
 * a bot with open deals stands in for "an open deal on its pair" only when it
 * has a single pair. A stopped multi-pair bot that still holds deals is
 * treated as live on all of its pairs: the warning may then name a pair whose
 * deal is closed, which is the safe side for a notice that never blocks.
 */
export function opposingSpotBotWarnings(params: {
  botId?: string | null
  exchangeUUID?: string | null
  pairs: string[]
  strategy?: string | null
  bots: OpposingSpotListBot[]
}): { symbol: string; message: string }[] {
  const { botId, exchangeUUID, strategy } = params
  const pairs = params.pairs.filter(Boolean)
  if (
    !exchangeUUID ||
    !pairs.length ||
    (strategy !== StrategyEnum.long && strategy !== StrategyEnum.short)
  ) {
    return []
  }
  const opposite =
    strategy === StrategyEnum.long ? StrategyEnum.short : StrategyEnum.long
  const bots: OpposingSpotBot[] = []
  const deals: OpposingSpotDeal[] = []
  for (const b of params.bots) {
    if (
      !b?._id ||
      `${b._id}` === `${botId ?? ''}` ||
      b.isDeleted ||
      b.exchangeUUID !== exchangeUUID ||
      b.settings?.strategy !== opposite
    ) {
      continue
    }
    const botPairs = [b.settings?.pair ?? []].flat().filter(Boolean)
    if (!botPairs.some((p) => pairs.includes(p))) {
      continue
    }
    const hasOpenDeals = (b.dealsInBot?.active ?? 0) > 0
    const single = botPairs.length === 1 ? botPairs[0] : undefined
    bots.push({
      botId: `${b._id}`,
      ...(b.settings?.name ? { name: b.settings.name } : {}),
      pairs: botPairs,
      running:
        RUNNING_STATUSES.has(`${b.status}`) || (hasOpenDeals && !single),
    })
    if (hasOpenDeals && single) {
      deals.push({ botId: `${b._id}`, symbol: single })
    }
  }
  if (!bots.length) {
    return []
  }
  return opposingSpotPairs(pairs, bots, deals).map(({ symbol, bots: holders }) => ({
    symbol,
    message: opposingSpotBotWarning({
      symbol,
      strategy: strategy as StrategyEnum,
      bots: holders,
    }),
  }))
}
