/**
 * "Alert message" tab of a Signal Bot's drawer (main-app spec 347 §Webhook):
 * the webhook URL, the messages to paste into TradingView and "Send test
 * signal". A Signal Bot has one uuid for both sides, so this takes the place
 * of the per-leg Webhook tab other bots show.
 */
import React from 'react';

import { DrawerSection } from '@/components/widgets/bots/drawer/DrawerSection';
import { invalidateSignalBotCaches } from '@/hooks/useSignalBots';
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
  if (!signalBot.uuid) return null;
  const exchange = signalBotExchange(signalBot);
  return (
    <DrawerSection
      widgetId={widgetId}
      widgetType="drawer-signal-alert"
      title="Alert message"
    >
      <SignalWebhookPanel
        uuid={signalBot.uuid}
        allowShort={signalBot.signalSettings?.allowShort ?? false}
        pairs={signalBotPairSymbols(signalBot)}
        {...(exchange ? { exchange } : {})}
        onTestSent={handleTestSent}
        {...(typeof signalBot.paperContext === 'boolean'
          ? { paperContext: signalBot.paperContext }
          : {})}
      />
    </DrawerSection>
  );
};

export default DrawerSignalAlert;
