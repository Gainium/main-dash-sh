/**
 * "Alert message" tab of a Signal Bot's drawer (main-app spec 347 §Webhook):
 * the webhook URL, the messages to paste into TradingView and "Send test
 * signal". A Signal Bot has one uuid for both sides, so this takes the place
 * of the per-leg Webhook tab other bots show.
 *
 * Bot reads carry an empty uuid (main-app spec 580): the owner clicks "Show
 * webhook address", which asks `botWebhook` for the container's uuid and its
 * signal secret (each ask is recorded in the bot's events). Until then only
 * that button shows. The secret falls back to `getSignalBot` (owner only).
 */
import React from 'react';

import { BotWebhookAddressPanel } from '@/components/webhook/BotWebhookAddressPanel';
import { DrawerSection } from '@/components/widgets/bots/drawer/DrawerSection';
import { useBotWebhook } from '@/hooks/useBotWebhooks';
import {
  invalidateSignalBotCaches,
  useSignalBot,
} from '@/hooks/useSignalBots';
import type { SignalListBot } from '@/types/signalBot';

import { SignalWebhookPanel } from '../SignalWebhookPanel';
import { signalBotExchange, signalBotPairSymbols } from '../signalBotStatus';

export interface DrawerSignalAlertProps {
  widgetId: string;
  signalBot: SignalListBot;
  /** Called after a test signal (the Signals tab refreshes). */
  onTestSent?: () => void;
}

export const DrawerSignalAlert: React.FC<DrawerSignalAlertProps> = ({
  widgetId,
  signalBot,
  onTestSent,
}) => {
  const handleTestSent = React.useCallback(() => {
    invalidateSignalBotCaches();
    onTestSent?.();
  }, [onTestSent]);
  const { bot: fullBot } = useSignalBot(signalBot._id);
  // A Signal Bot is a hedge DCA container: it is asked for by its own id.
  const webhook = useBotWebhook(signalBot._id, 'hedgeDca');
  const secret =
    webhook.data?.secret ??
    (fullBot?._id === signalBot._id ? fullBot.signalSecret : null);
  const pairs = React.useMemo(() => {
    const held = signalBotPairSymbols(signalBot);
    // A new bot has no pairs until its first signal: test on an allowed one.
    return held.length ? held : (signalBot.signalSettings?.allowPairs ?? []);
  }, [signalBot]);
  const exchange = signalBotExchange(signalBot);
  const uuid = webhook.data?.uuid;
  return (
    <DrawerSection
      widgetId={widgetId}
      widgetType="drawer-signal-alert"
      title="Alert message"
    >
      <BotWebhookAddressPanel webhook={webhook} secretControls={false} />
      {uuid ? (
        <SignalWebhookPanel
          key={uuid}
          uuid={uuid}
        allowShort={signalBot.signalSettings?.allowShort ?? false}
        pairs={pairs}
        secret={secret ?? null}
        botId={signalBot._id}
        {...(exchange ? { exchange } : {})}
        onTestSent={handleTestSent}
        {...(typeof signalBot.paperContext === 'boolean'
          ? { paperContext: signalBot.paperContext }
          : {})}
        />
      ) : null}
    </DrawerSection>
  );
};

export default DrawerSignalAlert;
