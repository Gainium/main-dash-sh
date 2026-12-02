/**
 * Which deal-store bucket a socket `bot deal update` belongs to.
 *
 * A deal of a hedge leg or a Signal Bot leg (the event, or the deal itself,
 * carries `parentBotId`) belongs to no bucket: those deals are not DCA / Combo
 * deals and their lists read them through their own queries
 * (`hedgeDcaDealList`, `hedgeComboDealList`), which never touch this store.
 * Writing them here put them in the DCA / Combo deal lists until the next full
 * reconcile.
 */
export type DealEventBucket = 'dca' | 'combo' | 'terminal';

export function dealEventBucket(event: {
  botType?: string | undefined;
  parentBotId?: string | null | undefined;
  data?: Record<string, unknown> | undefined;
}): DealEventBucket | null {
  if (event.parentBotId || event.data?.['parentBotId']) return null;
  if (event.botType === 'combo') return 'combo';
  return event.data?.['type'] === 'terminal' ? 'terminal' : 'dca';
}
