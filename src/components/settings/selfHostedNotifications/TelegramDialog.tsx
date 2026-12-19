import { ExternalLink, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InlineError } from '@/components/ui/inline-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { useNotificationSettings } from '@/hooks/useNotificationSettings';
import { toast } from '@/lib/toast';

const CHECK_MS = 3000;

/** Step 1: the bot token. Step 2: open the bot and press Start. */
export const TelegramDialog = ({ onClose }: { onClose: () => void }) => {
  const { settings, connectTelegram, linkChat, disconnect } =
    useNotificationSettings();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linkUrl = settings?.telegram?.linkUrl ?? null;

  const check = useRef(linkChat);
  const close = useRef(onClose);
  useEffect(() => {
    check.current = linkChat;
    close.current = onClose;
  });

  // While the link is open, ask whether Start was pressed. The next check is
  // set only after the last one answered, so a slow API is never piled on.
  useEffect(() => {
    if (!linkUrl) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const next = await check.current();
        if (stopped) return;
        setError(null);
        if (next.telegram?.connected) {
          toast.success('Telegram connected');
          close.current();
          return;
        }
      } catch (e) {
        if (stopped) return;
        setError((e as Error).message);
      }
      timer = setTimeout(() => void tick(), CHECK_MS);
    };
    timer = setTimeout(() => void tick(), CHECK_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [linkUrl]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await connectTelegram(token);
      setToken('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Connect Telegram</DialogTitle>
        </DialogHeader>
        {linkUrl ? (
          <div className="space-y-md">
            <Button asChild className="w-full">
              <a href={linkUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
                Open @{settings?.telegram?.botUsername} and press Start
              </a>
            </Button>
            <div className="flex items-center justify-center gap-xs text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Waiting for Start
            </div>
            {error && <InlineError size="compact" message={error} />}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setError(null);
                  disconnect('telegram').catch((e: Error) =>
                    setError(e.message)
                  );
                }}
              >
                Use another token
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="space-y-md"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="space-y-xs">
              <div className="flex items-center gap-xs">
                <Label htmlFor="telegram-bot-token">Bot token</Label>
                <Tooltip tooltip="In Telegram, open @BotFather, send /newbot and copy the token it gives you. Use a bot of its own: the token is stored encrypted on your installation and is only used to send you alerts.">
                  <InfoIcon />
                </Tooltip>
              </div>
              <Input
                id="telegram-bot-token"
                type="password"
                autoComplete="off"
                placeholder="123456789:AA…"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
            {error && <InlineError size="compact" message={error} />}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !token.trim()}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Continue
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
