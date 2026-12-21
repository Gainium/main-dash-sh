import { describe, expect, it } from 'vitest';

import { generateWebhookPayload, webhookIdFields } from '@/lib/webhookUtils';
import { WebhookActionEnum } from '@/types/webhook';

describe('webhook payloads carry the secret when the bot requires one', () => {
  it('puts the secret right after the uuid', () => {
    const payload = generateWebhookPayload(WebhookActionEnum.start, 'u-1', {
      secret: 's-1',
      symbol: 'BTC_USDT',
    });
    expect(Object.keys(payload)).toEqual(['action', 'uuid', 'secret', 'symbol']);
    expect(payload.secret).toBe('s-1');
  });

  it('leaves the secret out when there is none', () => {
    const payload = generateWebhookPayload(WebhookActionEnum.startBot, 'u-1');
    expect(payload).toEqual({ action: WebhookActionEnum.startBot, uuid: 'u-1' });
    expect(webhookIdFields('u-1', null)).toEqual({ uuid: 'u-1' });
    expect(webhookIdFields('u-1', 's-1')).toEqual({ uuid: 'u-1', secret: 's-1' });
  });
});
