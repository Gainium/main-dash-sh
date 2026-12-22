/**
 * Panic close — stop bots and close their open deals at market. The feature
 * itself (confirmation, live result, banner) is supplied by the host app;
 * unregistered (the default) ⇒ the action is offered nowhere.
 */
import type { BotKind } from '@/features/bots/actions/botActions';

export type PanicCloseScope =
  | { kind: 'all' }
  | { kind: 'bots'; bots: { botId: string; botType: BotKind }[] };

type OpenPanicClose = (scope: PanicCloseScope) => void;

let open: OpenPanicClose | null = null;

/** Call once at boot, before the first render. */
export function registerPanicClose(fn: OpenPanicClose | null): void {
  open = fn;
}

export const isPanicCloseAvailable = (): boolean => open !== null;

/** Opens the confirmation; nothing is stopped or closed before the user confirms. */
export function openPanicClose(scope: PanicCloseScope): void {
  open?.(scope);
}
