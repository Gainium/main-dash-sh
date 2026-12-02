/**
 * Signal Bot "Alert message" panel (main-app spec 347 §Dashboard).
 *
 * Shows the `/trade_signal` webhook URL and the messages to paste into
 * TradingView: one strategy alert (tab "TradingView strategy") or the four
 * manual actions (tab "Manual actions"). Every block has a copy button,
 * modelled on the DCA bot webhook settings.
 */
import { Check, Copy } from 'lucide-react';
import React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { copyToClipboard, generateWebhookUrl } from '@/lib/webhookUtils';

import {
  buildManualActionMessage,
  buildStrategyAlertMessage,
  visibleManualActions,
} from './signalAlertTemplates';

export interface SignalWebhookPanelProps {
  /** The Signal Bot container uuid (never a leg uuid). */
  uuid: string;
  allowShort: boolean;
  paperContext?: boolean;
}

const STRATEGY_HOW_TO =
  'In TradingView, open the strategy on the chart and create ONE alert on it (condition: the strategy, "Order fills" or "alert() function calls"). Paste this message into the alert, turn on Webhook URL under Notifications and paste the webhook URL. The bot follows the strategy position for every pair of the bot.';

const MANUAL_HOW_TO =
  'Use these for indicator alerts and scripts: one alert per action, with the message of that action and the webhook URL. "{{ticker}}" is filled in by TradingView; from a script, send the pair instead.';

const useCopy = () => {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const timer = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    []
  );
  const copy = React.useCallback(async (value: string, id: string) => {
    const ok = await copyToClipboard(value);
    if (!ok) return;
    setCopiedId(id);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopiedId(null), 2000);
  }, []);
  return { copiedId, copy };
};

const CopyButton: React.FC<{
  copied: boolean;
  label: string;
  onClick: () => void;
}> = ({ copied, label, onClick }) => (
  <Tooltip tooltip={copied ? 'Copied!' : label}>
    <Button
      type="button"
      size="icon"
      variant="outline"
      onClick={onClick}
      className="h-8 w-8 shrink-0"
      aria-label={label}
    >
      {copied ? (
        <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
      ) : (
        <Copy className="h-4 w-4" />
      )}
    </Button>
  </Tooltip>
);

const CodeBlock: React.FC<{
  value: string;
  id: string;
  copyLabel: string;
  copiedId: string | null;
  onCopy: (value: string, id: string) => void;
}> = ({ value, id, copyLabel, copiedId, onCopy }) => (
  <div className="flex gap-xs items-start">
    <pre
      className="flex-1 min-w-0 overflow-x-auto rounded-lg border border-dashed border-border/60 bg-muted/40 p-sm text-xs font-mono whitespace-pre"
      data-testid={`signal-message-${id}`}
    >
      {value}
    </pre>
    <CopyButton
      copied={copiedId === id}
      label={copyLabel}
      onClick={() => onCopy(value, id)}
    />
  </div>
);

export const SignalWebhookPanel: React.FC<SignalWebhookPanelProps> = ({
  uuid,
  allowShort,
  paperContext,
}) => {
  const { copiedId, copy } = useCopy();
  const webhookUrl = React.useMemo(() => generateWebhookUrl(), []);
  const strategyMessage = React.useMemo(
    () => buildStrategyAlertMessage(uuid),
    [uuid]
  );
  const manualActions = React.useMemo(
    () => visibleManualActions(allowShort),
    [allowShort]
  );

  return (
    <Card className="space-y-md" data-testid="signal-webhook-panel">
      <CardHeader className="p-0">
        <div className="flex flex-col gap-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <CardTitle className="text-base">Alert message</CardTitle>
          {paperContext !== undefined ? (
            <Badge variant={paperContext ? 'outline' : 'default'}>
              {paperContext ? 'Paper trading' : 'Live trading'}
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-md px-0">
        <div className="space-y-xs">
          <div className="text-sm font-medium">Webhook URL</div>
          <div className="flex gap-xs items-start">
            <div className="flex-1 rounded-lg border border-dashed border-border/60 bg-muted/40 p-sm">
              <div className="break-all text-xs sm:text-sm font-mono">
                {webhookUrl}
              </div>
            </div>
            <CopyButton
              copied={copiedId === 'webhook-url'}
              label="Copy webhook URL"
              onClick={() => copy(webhookUrl, 'webhook-url')}
            />
          </div>
        </div>

        <Tabs defaultValue="strategy" className="w-full">
          <TabsList className="w-auto!" fullWidth={false}>
            <TabsTrigger value="strategy">TradingView strategy</TabsTrigger>
            <TabsTrigger value="manual">Manual actions</TabsTrigger>
          </TabsList>
          <TabsContent value="strategy" className="mt-sm space-y-xs">
            <div className="flex items-center gap-xs text-sm font-medium">
              Strategy alert message
              <Tooltip tooltip={STRATEGY_HOW_TO}>
                <InfoIcon />
              </Tooltip>
            </div>
            <CodeBlock
              value={strategyMessage}
              id="strategy"
              copyLabel="Copy alert message"
              copiedId={copiedId}
              onCopy={copy}
            />
          </TabsContent>
          <TabsContent value="manual" className="mt-sm space-y-md">
            <div className="flex items-center gap-xs text-sm font-medium">
              Manual action messages
              <Tooltip tooltip={MANUAL_HOW_TO}>
                <InfoIcon />
              </Tooltip>
            </div>
            {manualActions.map((a) => (
              <div key={a.action} className="space-y-xs">
                <div className="flex items-center gap-xs text-sm">
                  {a.label}
                  <Tooltip tooltip={a.tooltip}>
                    <InfoIcon />
                  </Tooltip>
                </div>
                <CodeBlock
                  value={buildManualActionMessage(uuid, a.action)}
                  id={a.action}
                  copyLabel={`Copy ${a.label.toLowerCase()} message`}
                  copiedId={copiedId}
                  onCopy={copy}
                />
              </div>
            ))}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
};

export default SignalWebhookPanel;
