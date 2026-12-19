import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { IS_SH } from '@/config/mode';
import { GraphQLClient, type ReturnResult } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';

/**
 * Telegram and email alerts of a self-hosted installation. The API never
 * returns the bot token or the SMTP password, only whether one is saved.
 */
export type NotificationChannel = 'telegram' | 'email';
export type EmailSecurity = 'tls' | 'starttls' | 'none';

export type NotificationSettingsData = {
  telegram: {
    botUsername: string;
    connected: boolean;
    chatName: string | null;
    linkUrl: string | null;
    error: string | null;
  } | null;
  email: {
    host: string;
    port: number;
    security: EmailSecurity;
    user: string | null;
    hasPassword: boolean;
    from: string;
    to: string;
    error: string | null;
  } | null;
  availableEvents: string[];
  telegramEvents: string[];
  emailEvents: string[];
};

export type EmailInput = {
  host: string;
  port: number;
  security: EmailSecurity;
  user?: string;
  password?: string;
  from: string;
  to: string;
};

const FIELDS = `
  status
  reason
  data {
    telegram { botUsername connected chatName linkUrl error }
    email { host port security user hasPassword from to error }
    availableEvents
    telegramEvents
    emailEvents
  }
`;

const GET = `query getNotificationSettings { getNotificationSettings { ${FIELDS} } }`;

const CALLS = {
  connectTelegram: {
    field: 'connectNotificationTelegram',
    query: `mutation connectNotificationTelegram($token: String!) {
      connectNotificationTelegram(token: $token) { ${FIELDS} }
    }`,
  },
  linkChat: {
    field: 'linkNotificationTelegramChat',
    query: `mutation linkNotificationTelegramChat {
      linkNotificationTelegramChat { ${FIELDS} }
    }`,
  },
  connectEmail: {
    field: 'connectNotificationEmail',
    query: `mutation connectNotificationEmail($input: NotificationEmailInput!) {
      connectNotificationEmail(input: $input) { ${FIELDS} }
    }`,
  },
  disconnect: {
    field: 'disconnectNotificationChannel',
    query: `mutation disconnectNotificationChannel($channel: NotificationChannel!) {
      disconnectNotificationChannel(channel: $channel) { ${FIELDS} }
    }`,
  },
  saveEvents: {
    field: 'saveNotificationEvents',
    query: `mutation saveNotificationEvents($telegram: [String!]!, $email: [String!]!) {
      saveNotificationEvents(telegram: $telegram, email: $email) { ${FIELDS} }
    }`,
  },
  sendTest: {
    field: 'sendTestNotification',
    query: `mutation sendTestNotification($channel: NotificationChannel!) {
      sendTestNotification(channel: $channel) { ${FIELDS} }
    }`,
  },
} as const;

type CallName = keyof typeof CALLS;
type Call = { name: CallName; variables?: Record<string, unknown> };

const QUERY_KEY = ['self-hosted-notification-settings'];

const request = async (
  token: string | undefined,
  field: string,
  query: string,
  variables?: Record<string, unknown>
): Promise<NotificationSettingsData> => {
  const endpoint =
    import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
  const client = new GraphQLClient(endpoint, token);
  const res = await client.request<
    Record<string, ReturnResult<NotificationSettingsData>>
  >(query, variables);
  const answer = res?.[field];
  if (answer?.status !== 'OK' || !answer.data) {
    throw new Error(answer?.reason || 'Request failed');
  }
  return answer.data;
};

export function useNotificationSettings() {
  const token = useAuthStore((s) => s.tokens?.accessToken);
  const queryClient = useQueryClient();

  // An API older than this dashboard has no such query. The columns then stay
  // away, as they do before the first answer.
  const { data } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => request(token, 'getNotificationSettings', GET),
    enabled: IS_SH && !!token,
    retry: false,
  });

  const { mutateAsync } = useMutation({
    mutationFn: ({ name, variables }: Call) =>
      request(token, CALLS[name].field, CALLS[name].query, variables),
    onSuccess: (next) => queryClient.setQueryData(QUERY_KEY, next),
    // A failed test stores why; show what the server has now.
    onError: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  });

  const run = (name: CallName, variables?: Record<string, unknown>) =>
    mutateAsync(variables ? { name, variables } : { name });

  return {
    settings: data,
    connectTelegram: (botToken: string) =>
      run('connectTelegram', { token: botToken }),
    linkChat: () => run('linkChat'),
    connectEmail: (input: EmailInput) => run('connectEmail', { input }),
    disconnect: (channel: NotificationChannel) =>
      run('disconnect', { channel }),
    sendTest: (channel: NotificationChannel) => run('sendTest', { channel }),
    toggleEvent: async (
      channel: NotificationChannel,
      event: string,
      on: boolean
    ) => {
      // Read from the cache, so two quick clicks build on each other.
      const now = queryClient.getQueryData<NotificationSettingsData>(QUERY_KEY);
      if (!now) return;
      const field = channel === 'telegram' ? 'telegramEvents' : 'emailEvents';
      const next = {
        ...now,
        [field]: [
          ...now[field].filter((e) => e !== event),
          ...(on ? [event] : []),
        ],
      };
      queryClient.setQueryData(QUERY_KEY, next);
      await run('saveEvents', {
        telegram: next.telegramEvents,
        email: next.emailEvents,
      });
    },
  };
}
