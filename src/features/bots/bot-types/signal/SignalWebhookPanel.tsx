/**
 * Signal Bot "Alert message" panel (main-app spec 347 §Dashboard, §Reviewing
 * signals).
 *
 * Shows the `/trade_signal` webhook URL and the messages to paste into
 * TradingView: one strategy alert (tab "TradingView strategy") or the four
 * manual actions (tab "Manual actions"). Every block has a copy button,
 * modelled on the DCA bot webhook settings, and a "Send test signal" button
 * that posts the same message with sample values and `"test": true` to the
 * same URL: the server runs every check and plans it, trades nothing, and logs
 * it with outcome "test".
 *
 * Every message carries the bot's webhook secret right after the uuid. The
 * owner sees it in full and can replace it ("Regenerate secret", themed confirm: the
 * old secret stops working at once). Without it (demo, not the owner) the
 * messages show a placeholder, and no test can be sent.
 */
import { Check, Copy, KeyRound, Send } from 'lucide-react';
import React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import WebhooksDisabledWarning from '@/components/webhook/WebhooksDisabledWarning';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { useLatestPrices } from '@/hooks/useLatestPrices';
import {
  postTestSignal,
  useRegenerateSignalSecret,
  type TestSignalResult,
} from '@/hooks/useSignalBots';
import { useIsReadOnly } from '@/lib/demoMode';
import { toast } from '@/lib/toast';
import { copyToClipboard, generateWebhookUrl } from '@/lib/webhookUtils';
import { normalizePairKey } from '@/utils/pairs';

import {
  SIGNAL_SECRET_PLACEHOLDER,
  buildManualActionMessage,
  buildManualTestPayload,
  buildStrategyAlertMessage,
  buildStrategyTestPayload,
  visibleManualActions,
  type SignalManualAction,
} from './signalAlertTemplates';
import { SIGNAL_TOOLTIPS } from './signalTooltips';

export interface SignalWebhookPanelProps {
  /** The Signal Bot container uuid (never a leg uuid). */
  uuid: string;
  allowShort: boolean;
  paperContext?: boolean;
  /** The bot's pairs: a test signal is sent for one of them. */
  pairs?: string[];
  /** The bot's exchange, used as the test signal's `exchange`. */
  exchange?: string;
  /** Called after a test signal was answered (e.g. refresh the log). */
  onTestSent?: () => void;
  /**
   * The bot's webhook secret (owner only). Null/absent: the messages show a
   * placeholder and nothing can be tested or regenerated.
   */
  secret?: string | null;
  /** The Signal Bot id, needed to create a new secret. */
  botId?: string;
}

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
  tooltip: string;
  onClick: () => void;
}> = ({ copied, label, tooltip, onClick }) => (
  <Tooltip tooltip={copied ? 'Copied!' : tooltip}>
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
      tooltip={SIGNAL_TOOLTIPS.copyMessage}
      onClick={() => onCopy(value, id)}
    />
  </div>
);

type TestState = {
  pending: boolean;
  result: TestSignalResult | null;
};

const TestResult: React.FC<{ state: TestState | undefined }> = ({ state }) => {
  if (!state?.result) return null;
  const { ok, reason, plan } = state.result;
  // A planned test shows its plan; the generic "nothing was traded" alone
  // hides what the bot would do.
  // A no-op test answers with the planner's reason only; say it was a test.
  const text = plan.length
    ? `Nothing traded. Would: ${plan.join(' → ')}`
    : ok && reason && !/^Test signal/.test(reason)
      ? `Nothing traded. Would do nothing: ${reason}`
      : reason || (ok ? 'Accepted' : 'Refused');
  return (
    <span
      className={`text-xs ${ok ? 'text-muted-foreground' : 'text-loss'}`}
      role="status"
    >
      {text}
    </span>
  );
};

const TestButton: React.FC<{
  id: string;
  state: TestState | undefined;
  disabled: boolean;
  onSend: () => void;
}> = ({ id, state, disabled, onSend }) => (
  <div className="flex flex-wrap items-center gap-xs">
    <Tooltip tooltip={SIGNAL_TOOLTIPS.sendTest}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || state?.pending}
        onClick={onSend}
        data-testid={`signal-test-${id}`}
      >
        <Send className="h-4 w-4" />
        {state?.pending ? 'Sending…' : 'Send test signal'}
      </Button>
    </Tooltip>
    <TestResult state={state} />
  </div>
);

export const SignalWebhookPanel: React.FC<SignalWebhookPanelProps> = ({
  uuid,
  allowShort,
  paperContext,
  pairs = [],
  exchange,
  onTestSent,
  secret: secretProp,
  botId,
}) => {
  const { copiedId, copy } = useCopy();
  const readOnly = useIsReadOnly();
  const webhookUrl = React.useMemo(() => generateWebhookUrl(), []);

  // A regenerated secret shows at once, before the bot query refetches.
  const [secret, setSecret] = React.useState<string | null>(secretProp ?? null);
  React.useEffect(() => {
    setSecret(secretProp ?? null);
  }, [secretProp]);
  const regenerate = useRegenerateSignalSecret();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const canRegenerate = !!secret && !!botId && !readOnly;
  const handleRegenerate = React.useCallback(async () => {
    if (!botId) return;
    try {
      const next = await regenerate.mutateAsync(botId);
      setSecret(next);
      toast.success('New secret created. Update your TradingView alerts.');
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'Could not create a new secret'
      );
    }
  }, [botId, regenerate]);

  const strategyMessage = React.useMemo(
    () => buildStrategyAlertMessage(uuid, secret),
    [uuid, secret]
  );
  const manualActions = React.useMemo(
    () => visibleManualActions(allowShort),
    [allowShort]
  );

  const [testPair, setTestPair] = React.useState<string>(pairs[0] ?? '');
  React.useEffect(() => {
    if (!pairs.includes(testPair)) setTestPair(pairs[0] ?? '');
  }, [pairs, testPair]);

  const prices = useLatestPrices(pairs.length > 0);
  const samplePrice = React.useMemo(() => {
    if (!testPair) return undefined;
    const key = normalizePairKey(testPair);
    const wanted = (exchange ?? '').toLowerCase();
    const matches = prices.filter((p) => normalizePairKey(p.symbol) === key);
    return (
      matches.find((p) => String(p.exchange).toLowerCase() === wanted) ??
      matches[0]
    )?.price;
  }, [prices, testPair, exchange]);

  const [tests, setTests] = React.useState<Record<string, TestState>>({});
  const sendTest = React.useCallback(
    async (id: string, payload: Record<string, unknown>) => {
      setTests((prev) => ({ ...prev, [id]: { pending: true, result: null } }));
      const result = await postTestSignal(webhookUrl, payload);
      setTests((prev) => ({ ...prev, [id]: { pending: false, result } }));
      onTestSent?.();
    },
    [webhookUrl, onTestSent]
  );

  const sample = {
    uuid,
    secret,
    symbol: testPair,
    ...(exchange ? { exchange } : {}),
    ...(samplePrice !== undefined ? { price: samplePrice } : {}),
  };
  const canTest = !!testPair && !!secret;

  return (
    <div className="space-y-md" data-testid="signal-webhook-panel">
      <WebhooksDisabledWarning />
      <div className="space-y-md">
        <div className="space-y-xs">
          <div className="flex items-center gap-xs text-sm font-medium">
            Webhook URL
            <Tooltip tooltip={SIGNAL_TOOLTIPS.webhookUrl}>
              <InfoIcon />
            </Tooltip>
            {paperContext !== undefined ? (
              <Tooltip tooltip={SIGNAL_TOOLTIPS.tradingMode}>
                <Badge
                  variant={paperContext ? 'outline' : 'default'}
                  className="ml-auto"
                >
                  {paperContext ? 'Paper trading' : 'Live trading'}
                </Badge>
              </Tooltip>
            ) : null}
          </div>
          <div className="flex gap-xs items-start">
            <div className="flex-1 rounded-lg border border-dashed border-border/60 bg-muted/40 p-sm">
              <div className="break-all text-xs sm:text-sm font-mono">
                {webhookUrl}
              </div>
            </div>
            <CopyButton
              copied={copiedId === 'webhook-url'}
              label="Copy webhook URL"
              tooltip={SIGNAL_TOOLTIPS.copyWebhookUrl}
              onClick={() => copy(webhookUrl, 'webhook-url')}
            />
          </div>
        </div>

        <div className="space-y-xs">
          <div className="flex items-center gap-xs text-sm font-medium">
            Secret
            <Tooltip
              tooltip={secret ? SIGNAL_TOOLTIPS.secret : SIGNAL_TOOLTIPS.noSecret}
            >
              <InfoIcon />
            </Tooltip>
          </div>
          {secret ? (
            <div className="flex gap-xs items-start">
              <div className="flex-1 min-w-0 rounded-lg border border-dashed border-border/60 bg-muted/40 p-sm">
                <div
                  className="break-all text-xs sm:text-sm font-mono"
                  data-testid="signal-secret"
                >
                  {secret}
                </div>
              </div>
              <CopyButton
                copied={copiedId === 'secret'}
                label="Copy secret"
                tooltip="Copy the secret."
                onClick={() => copy(secret, 'secret')}
              />
              {canRegenerate ? (
                <Tooltip tooltip={SIGNAL_TOOLTIPS.regenerateSecret}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0"
                    disabled={regenerate.isPending}
                    onClick={() => setConfirmOpen(true)}
                    data-testid="signal-regenerate-secret"
                  >
                    <KeyRound className="h-4 w-4" />
                    {regenerate.isPending ? 'Regenerating…' : 'Regenerate secret'}
                  </Button>
                </Tooltip>
              ) : null}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-border/60 bg-muted/40 p-sm text-xs sm:text-sm font-mono text-muted-foreground">
              {SIGNAL_SECRET_PLACEHOLDER}
            </div>
          )}
        </div>

        {pairs.length > 1 ? (
          <div className="flex flex-wrap items-center gap-xs text-sm">
            <span className="flex items-center gap-xs font-medium">
              Test pair
              <Tooltip tooltip={SIGNAL_TOOLTIPS.testPair}>
                <InfoIcon />
              </Tooltip>
            </span>
            <Select value={testPair} onValueChange={setTestPair}>
              <SelectTrigger className="w-44" data-testid="signal-test-pair">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pairs.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <Tabs defaultValue="strategy" className="w-full">
          <TabsList className="w-auto!" fullWidth={false}>
            <TabsTrigger value="strategy">TradingView strategy</TabsTrigger>
            <TabsTrigger value="manual">Manual actions</TabsTrigger>
          </TabsList>
          <TabsContent value="strategy" className="mt-sm space-y-xs">
            <div className="flex items-center gap-xs text-sm font-medium">
              Strategy alert message
              <Tooltip tooltip={SIGNAL_TOOLTIPS.strategyMessage}>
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
            <TestButton
              id="strategy"
              state={tests['strategy']}
              disabled={!canTest}
              onSend={() =>
                void sendTest('strategy', buildStrategyTestPayload(sample))
              }
            />
          </TabsContent>
          <TabsContent value="manual" className="mt-sm space-y-md">
            <div className="flex items-center gap-xs text-sm font-medium">
              Manual action messages
              <Tooltip tooltip={SIGNAL_TOOLTIPS.manualMessages}>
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
                  value={buildManualActionMessage(
                    uuid,
                    a.action,
                    undefined,
                    secret
                  )}
                  id={a.action}
                  copyLabel={`Copy ${a.label.toLowerCase()} message`}
                  copiedId={copiedId}
                  onCopy={copy}
                />
                <TestButton
                  id={a.action}
                  state={tests[a.action]}
                  disabled={!canTest}
                  onSend={() =>
                    void sendTest(
                      a.action,
                      buildManualTestPayload(a.action as SignalManualAction, sample)
                    )
                  }
                />
              </div>
            ))}
          </TabsContent>
        </Tabs>
      </div>
      <ConfirmationDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Create a new secret?"
        description="The old secret stops working immediately: update the message in every TradingView alert of this bot."
        confirmText="Create new secret"
        variant="destructive"
        onConfirm={() => void handleRegenerate()}
      />
    </div>
  );
};

export default SignalWebhookPanel;
