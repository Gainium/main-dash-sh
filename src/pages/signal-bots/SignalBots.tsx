/**
 * Signal Bot — list page. Routes: `/signal`, `/signal/view/:id` (drawer).
 *
 * A Signal Bot is a hedge DCA container of kind `signal` (main-app spec 347),
 * so this is the standard hedge DCA list page in its Signal variant: same
 * header and stats, Bots/Deals toggle, cards/table, filters, bulk actions and
 * the standard bot drawer, with the Signal columns and drawer tabs added in
 * the standard slots.
 */
import { HedgeDcaBotsList } from '@/pages/hedge-bots/HedgeDcaBots';
import { SignalAccessGuard } from './SignalAccessGuard';

const SignalBots = () => (
  <SignalAccessGuard>
    <HedgeDcaBotsList variant="signal" />
  </SignalAccessGuard>
);

export default SignalBots;
