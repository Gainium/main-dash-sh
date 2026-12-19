import { Loader2, Mail, Send, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { InlineError } from '@/components/ui/inline-error';
import {
  useNotificationSettings,
  type NotificationChannel,
} from '@/hooks/useNotificationSettings';
import { toast } from '@/lib/toast';

import { EmailDialog } from './EmailDialog';
import { TelegramDialog } from './TelegramDialog';

type CardInfo = {
  id: NotificationChannel;
  label: string;
  Icon: LucideIcon;
  /** Set once the channel can send. */
  target: string | null;
  error: string | null;
};

/** One row per channel: where it sends, and the buttons to change that. */
export const NotificationChannelCards = () => {
  const { settings, disconnect, sendTest } = useNotificationSettings();
  const [editing, setEditing] = useState<NotificationChannel | null>(null);
  const [removing, setRemoving] = useState<CardInfo | null>(null);
  const [testing, setTesting] = useState<NotificationChannel | null>(null);

  if (!settings) return null;
  const { telegram, email } = settings;

  const cards: CardInfo[] = [
    {
      id: 'telegram',
      label: 'Telegram',
      Icon: Send,
      target: telegram?.connected
        ? `@${telegram.botUsername} → ${telegram.chatName}`
        : null,
      error: telegram?.error ?? null,
    },
    {
      id: 'email',
      label: 'Email',
      Icon: Mail,
      target: email?.to ?? null,
      error: email?.error ?? null,
    },
  ];

  const test = async (channel: NotificationChannel) => {
    setTesting(channel);
    try {
      await sendTest(channel);
      toast.success('Test message sent');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(null);
    }
  };

  return (
    <>
      {cards.map((c) => (
        <div
          key={c.id}
          data-testid={`notification-channel-${c.id}`}
          className="space-y-sm rounded-lg bg-surface-1 px-md py-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <div className="flex min-w-0 items-center gap-sm">
              <c.Icon
                className={`h-4 w-4 shrink-0 ${c.target ? 'text-primary' : 'text-muted-foreground'}`}
              />
              <div className="min-w-0">
                <p className="text-sm font-medium">{c.label}</p>
                {c.target && (
                  <p className="truncate text-xs text-muted-foreground">
                    {c.target}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-xs">
              {c.target ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={testing !== null}
                    onClick={() => void test(c.id)}
                  >
                    {testing === c.id && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    Send test
                  </Button>
                  {c.id === 'email' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditing(c.id)}
                    >
                      Edit
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRemoving(c)}
                  >
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={() => setEditing(c.id)}>
                  Connect
                </Button>
              )}
            </div>
          </div>
          {c.error && (
            <InlineError
              size="compact"
              title="Last message failed"
              message={c.error}
            />
          )}
        </div>
      ))}
      {editing === 'telegram' && (
        <TelegramDialog onClose={() => setEditing(null)} />
      )}
      {editing === 'email' && <EmailDialog onClose={() => setEditing(null)} />}
      <ConfirmationDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Disconnect ${removing?.label ?? ''}?`}
        description="Alerts stop until you connect it again."
        confirmText="Disconnect"
        variant="destructive"
        onConfirm={() => {
          if (!removing) return;
          disconnect(removing.id).catch((e: Error) => toast.error(e.message));
        }}
      />
    </>
  );
};
