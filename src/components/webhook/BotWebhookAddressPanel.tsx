/**
 * A bot's webhook address and secret, shown on request (main-app spec 580).
 *
 * Bot reads no longer carry the webhook address (`uuid`): the owner clicks
 * "Show webhook address", which asks `botWebhook` once (each ask is recorded
 * in the bot's events). Once shown, the address can be replaced, and the
 * secret turned on (one-way) or replaced. The look follows the Signal Bot
 * alert panel (dashed value boxes, outline copy buttons, themed confirms).
 *
 * The state comes from `useBotWebhook` in the parent, so the parent can fill
 * its payload templates with the same address and secret.
 */
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import React from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { InlineError } from '@/components/ui/inline-error';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import type { UseBotWebhookResult } from '@/hooks/useBotWebhooks';
import { useIsReadOnly } from '@/lib/demoMode';
import { copyToClipboard } from '@/lib/webhookUtils';

const TOOLTIPS = {
  address:
    'Identifies this bot in every webhook message (the "uuid" field). Anyone who has it can send this bot signals, so it is shown only when you ask for it, and each view is recorded in the bot\'s events.',
  secret:
    'Every webhook message for this bot must include this secret in a "secret" field. Signals without it are refused.',
  noSecret:
    'Without a secret, anyone who knows the UUID can control this bot. Once a secret is required, signals without it are refused.',
} as const;

const MASKED_SECRET = '••••••••••••••••';

/** Icon-only replace control; the confirm dialog carries the words. */
export const ReplaceButton: React.FC<{
  label: string;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}> = ({ label, busy, disabled, onClick, testId }) => (
  <Tooltip tooltip={busy ? 'Replacing…' : label}>
    <Button
      type="button"
      size="icon"
      variant="outline"
      onClick={onClick}
      disabled={disabled}
      className="h-8 w-8 shrink-0"
      aria-label={label}
      data-testid={testId}
    >
      <RefreshCw className={`h-4 w-4${busy ? ' animate-spin' : ''}`} />
    </Button>
  </Tooltip>
);

const CopyButton: React.FC<{
  copied: boolean;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}> = ({ copied, label, disabled, onClick }) => (
  <Tooltip tooltip={copied ? 'Copied!' : label}>
    <Button
      type="button"
      size="icon"
      variant="outline"
      onClick={onClick}
      disabled={disabled}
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

const ValueBox: React.FC<{ children: React.ReactNode; testId: string }> = ({
  children,
  testId,
}) => (
  <div className="flex-1 min-w-0 rounded-lg border border-dashed border-border/60 bg-muted/40 p-sm">
    <div className="break-all text-xs sm:text-sm font-mono" data-testid={testId}>
      {children}
    </div>
  </div>
);

export interface BotWebhookAddressPanelProps {
  webhook: UseBotWebhookResult;
  /** Locked plan or read-only surface: nothing can be shown or changed. */
  disabled?: boolean;
  /**
   * Show the secret controls (default). Off for a Signal Bot, whose secret is
   * always required and has its own panel.
   */
  secretControls?: boolean;
}

export const BotWebhookAddressPanel: React.FC<BotWebhookAddressPanelProps> = ({
  webhook,
  disabled = false,
  secretControls = true,
}) => {
  const readOnly = useIsReadOnly();
  const locked = disabled || readOnly || !webhook.available;
  const { data, pending, error } = webhook;

  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const timer = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    []
  );
  const copy = React.useCallback(async (value: string, id: string) => {
    if (!(await copyToClipboard(value))) return;
    setCopiedId(id);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const [showSecret, setShowSecret] = React.useState(false);
  const [confirm, setConfirm] = React.useState<
    'address' | 'requireSecret' | 'replaceSecret' | null
  >(null);

  const errorBox = error ? (
    <InlineError size="compact" message={error} />
  ) : null;

  if (!data) {
    return (
      <div className="space-y-xs" data-testid="bot-webhook-address">
        <div className="flex items-center gap-xs text-sm font-medium">
          UUID
          <Tooltip tooltip={TOOLTIPS.address}>
            <InfoIcon />
          </Tooltip>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={locked || pending === 'reveal'}
          onClick={() => void webhook.reveal()}
          data-testid="bot-webhook-reveal"
        >
          <Eye className="h-4 w-4" />
          {pending === 'reveal' ? 'Loading…' : 'Show UUID'}
        </Button>
        {errorBox}
      </div>
    );
  }

  const { uuid, secretRequired, secret } = data;

  return (
    <div className="space-y-md" data-testid="bot-webhook-address">
      <div className="space-y-xs">
        <div className="flex items-center gap-xs text-sm font-medium">
          UUID
          <Tooltip tooltip={TOOLTIPS.address}>
            <InfoIcon />
          </Tooltip>
        </div>
        <div className="flex gap-xs items-start">
          <ValueBox testId="bot-webhook-uuid">{uuid}</ValueBox>
          <CopyButton
            copied={copiedId === 'uuid'}
            label="Copy UUID"
            disabled={disabled}
            onClick={() => void copy(uuid, 'uuid')}
          />
          <ReplaceButton
            label="Replace UUID"
            busy={pending === 'address'}
            disabled={locked || pending !== null}
            onClick={() => setConfirm('address')}
            testId="bot-webhook-replace-address"
          />
        </div>
      </div>

      {secretControls ? (
      <div className="space-y-xs">
        <div className="flex items-center gap-xs text-sm font-medium">
          Secret
          <Tooltip
            tooltip={secretRequired ? TOOLTIPS.secret : TOOLTIPS.noSecret}
          >
            <InfoIcon />
          </Tooltip>
        </div>
        {secretRequired && secret ? (
          <div className="flex gap-xs items-start">
            <ValueBox testId="bot-webhook-secret">
              {showSecret ? secret : MASKED_SECRET}
            </ValueBox>
            <Tooltip tooltip={showSecret ? 'Hide secret' : 'Show secret'}>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="h-8 w-8 shrink-0"
                onClick={() => setShowSecret((v) => !v)}
                aria-label={showSecret ? 'Hide secret' : 'Show secret'}
              >
                {showSecret ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </Button>
            </Tooltip>
            <CopyButton
              copied={copiedId === 'secret'}
              label="Copy secret"
              disabled={disabled}
              onClick={() => void copy(secret, 'secret')}
            />
            <ReplaceButton
              label="Replace secret"
              busy={pending === 'secret'}
              disabled={locked || pending !== null}
              onClick={() => setConfirm('replaceSecret')}
              testId="bot-webhook-replace-secret"
            />
          </div>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={locked || pending !== null}
            onClick={() => setConfirm('requireSecret')}
            data-testid="bot-webhook-require-secret"
          >
            <KeyRound className="h-4 w-4" />
            {pending === 'secret' ? 'Saving…' : 'Require secret'}
          </Button>
        )}
      </div>
      ) : null}

      {errorBox}

      <ConfirmationDialog
        open={confirm === 'address'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Replace the UUID?"
        description="The old UUID stops working immediately: update every alert that sends to this bot."
        confirmText="Replace UUID"
        variant="destructive"
        onConfirm={() => void webhook.replaceAddress()}
      />
      <ConfirmationDialog
        open={confirm === 'requireSecret'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Require a secret?"
        description="This cannot be turned off: every alert must then include the secret, and signals without it are refused."
        confirmText="Require secret"
        variant="destructive"
        onConfirm={() => void webhook.requireSecret()}
      />
      <ConfirmationDialog
        open={confirm === 'replaceSecret'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Replace the secret?"
        description="The old secret stops working immediately: update every alert that sends to this bot."
        confirmText="Replace secret"
        variant="destructive"
        onConfirm={() => void webhook.requireSecret()}
      />
    </div>
  );
};

export default BotWebhookAddressPanel;
