import { Checkbox } from '@/components/ui/checkbox';
import {
  useNotificationSettings,
  type NotificationChannel,
} from '@/hooks/useNotificationSettings';
import { toast } from '@/lib/toast';
import {
  NOTIFICATION_TYPE_LABELS,
  type NotificationType,
} from '@/stores/notificationsSettingsStore';

const CHANNELS: { id: NotificationChannel; label: string }[] = [
  { id: 'telegram', label: 'Telegram' },
  { id: 'email', label: 'Email' },
];

/** Column headings, in the same order as {@link NotificationCells}. */
export const NotificationHeaders = () => {
  const { settings } = useNotificationSettings();
  if (!settings) return null;
  return (
    <>
      {CHANNELS.map((c) => (
        <th
          key={c.id}
          className="text-center py-sm px-md text-muted-foreground uppercase text-xs tracking-wider"
        >
          {c.label}
        </th>
      ))}
    </>
  );
};

export const NotificationCells = ({ type }: { type: NotificationType }) => {
  const { settings, toggleEvent } = useNotificationSettings();
  if (!settings) return null;
  const available = settings.availableEvents.includes(type);
  return (
    <>
      {CHANNELS.map((c) => {
        const ready =
          c.id === 'telegram'
            ? !!settings.telegram?.connected
            : !!settings.email;
        const on = (
          c.id === 'telegram' ? settings.telegramEvents : settings.emailEvents
        ).includes(type);
        return (
          <td key={c.id} className="py-md px-md text-center">
            {available && (
              <Checkbox
                checked={ready && on}
                disabled={!ready}
                aria-label={`${c.label}: ${NOTIFICATION_TYPE_LABELS[type]}`}
                onCheckedChange={(checked) => {
                  toggleEvent(c.id, type, checked === true).catch((e: Error) =>
                    toast.error(e.message)
                  );
                }}
                className="data-[state=checked]:bg-primary data-[state=checked]:border-primary disabled:opacity-50 disabled:cursor-not-allowed"
              />
            )}
          </td>
        );
      })}
    </>
  );
};
