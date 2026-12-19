import { Loader2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import {
  useNotificationSettings,
  type EmailSecurity,
} from '@/hooks/useNotificationSettings';
import { toast } from '@/lib/toast';

const SECURITY: { id: EmailSecurity; label: string; port: string }[] = [
  { id: 'starttls', label: 'STARTTLS', port: '587' },
  { id: 'tls', label: 'TLS', port: '465' },
  { id: 'none', label: 'None', port: '25' },
];

const Field = ({
  id,
  label,
  tooltip,
  children,
}: {
  id: string;
  label: string;
  tooltip?: string;
  children: ReactNode;
}) => (
  <div className="min-w-0 space-y-xs">
    <div className="flex items-center gap-xs">
      <Label htmlFor={id}>{label}</Label>
      {tooltip && (
        <Tooltip tooltip={tooltip}>
          <InfoIcon />
        </Tooltip>
      )}
    </div>
    {children}
  </div>
);

export const EmailDialog = ({ onClose }: { onClose: () => void }) => {
  const { settings, connectEmail } = useNotificationSettings();
  const saved = settings?.email;
  const [form, setForm] = useState({
    host: saved?.host ?? '',
    port: `${saved?.port ?? 587}`,
    security: saved?.security ?? ('starttls' as EmailSecurity),
    user: saved?.user ?? '',
    password: '',
    from: saved?.from ?? '',
    to: saved?.to ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (patch: Partial<typeof form>) =>
    setForm((f) => ({ ...f, ...patch }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await connectEmail({
        ...form,
        port: Number(form.port) || 0,
      });
      toast.success('Email saved');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const text = (
    key: 'host' | 'port' | 'user' | 'password' | 'from' | 'to',
    props: React.ComponentProps<typeof Input> = {}
  ) => (
    <Input
      id={`smtp-${key}`}
      value={form[key]}
      onChange={(e) => set({ [key]: e.target.value })}
      {...props}
    />
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Email server</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-md"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field
            id="smtp-host"
            label="SMTP server"
            tooltip="The outgoing mail server of your email provider, e.g. smtp.gmail.com."
          >
            {text('host', { placeholder: 'smtp.example.com' })}
          </Field>
          <div className="grid grid-cols-2 gap-md">
            <Field id="smtp-security" label="Encryption">
              <Select
                value={form.security}
                onValueChange={(v) =>
                  set({
                    security: v as EmailSecurity,
                    port: SECURITY.find((s) => s.id === v)?.port ?? form.port,
                  })
                }
              >
                <SelectTrigger id="smtp-security" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SECURITY.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field id="smtp-port" label="Port">
              {text('port', { inputMode: 'numeric' })}
            </Field>
            <Field id="smtp-user" label="Username">
              {text('user', { autoComplete: 'off' })}
            </Field>
            <Field
              id="smtp-password"
              label="Password"
              tooltip="Gmail, Outlook and others need an app password here, not your normal one. It is stored encrypted on your installation."
            >
              {text('password', {
                type: 'password',
                autoComplete: 'new-password',
                placeholder: saved?.hasPassword ? 'Saved' : '',
              })}
            </Field>
            <Field id="smtp-from" label="From">
              {text('from', { placeholder: 'bots@example.com' })}
            </Field>
            <Field id="smtp-to" label="Send to">
              {text('to', { placeholder: 'you@example.com' })}
            </Field>
          </div>
          {error && <InlineError size="compact" message={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={busy || !form.host || !form.from || !form.to}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
