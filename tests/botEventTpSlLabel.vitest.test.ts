/**
 * Runner note: Vitest, run from the parent:
 * `npx vitest run core/tests/botEventTpSlLabel.vitest.test.ts`
 *
 * The bot writes the event names "Take Profit" and "Stop Loss" for target
 * recalculations, close triggers and trailing steps, not only for fills. The
 * label has to come from what the text says: a recalculated target on an open
 * deal is an update, never "Take profit filled".
 */
import { describe, expect, it } from 'vitest';
import { classifyBotEvent } from '@/lib/botEventTaxonomy';
import { botEventToActivity } from '@/lib/activityEvents';
import type { BotEvent } from '@/hooks/useBotEvents';

const ev = (event: string, description: string): BotEvent =>
  ({
    _id: 'x',
    botId: 'b',
    botType: 'combo',
    userId: 'u',
    event,
    description,
    type: 'info',
    created: '2026-12-20T16:36:36.610Z',
    deal: 'd',
  }) as unknown as BotEvent;

describe('Take profit / stop loss event labels', () => {
  it('labels a recalculated TP price as an update, not a fill', () => {
    const e = ev(
      'Take Profit',
      'Set new TP price 768.1840276700133. Calculated TP: 5%, target TP: 5%'
    );
    const c = classifyBotEvent(e);
    expect(c.label).toBe('Updated');
    expect(c.side).toBeNull();
    expect(botEventToActivity(e).title).toBe('Take profit updated');
  });

  it('labels a recalculated SL price as an update, not a fill', () => {
    const e = ev(
      'Stop Loss',
      'Set new SL price 612.5. Calculated SL: 5%, target SL: 5%'
    );
    expect(classifyBotEvent(e).label).toBe('Updated');
    expect(botEventToActivity(e).title).toBe('Stop loss updated');
  });

  it('labels a close trigger as triggered', () => {
    expect(
      classifyBotEvent(
        ev('Take Profit', 'Deal close trigger. TP set: 768.18, TP last : 768.2')
      ).label
    ).toBe('Triggered');
    expect(
      classifyBotEvent(
        ev('Stop Loss', 'Deal close trigger. SL set: 600, SL last : 599.9')
      ).label
    ).toBe('Triggered');
    expect(
      classifyBotEvent(
        ev('Take Profit', 'Take Profit action triggered: price 700')
      ).label
    ).toBe('Triggered');
  });

  it('labels the trailing steps by what they report', () => {
    expect(
      classifyBotEvent(
        ev(
          'Take Profit',
          'Trailing take profit armed at 5.1% net profit; the deal closes when it falls back 1 points from its peak'
        )
      ).label
    ).toBe('Armed');
    const notClosed = classifyBotEvent(
      ev(
        'Take Profit',
        'Trailing take profit did not close: refused. The deal stays open with its orders placed again, and the trailing take profit waits for the take profit price again.'
      )
    );
    expect(notClosed.label).toBe('Not closed');
    expect(notClosed.variant).toBe('warning');
  });

  it('keeps "Filled" for text that reports a fill', () => {
    const c = classifyBotEvent(ev('Take Profit', 'Take profit order filled'));
    expect(c.label).toBe('Filled');
    expect(c.variant).toBe('profit');
  });
});

describe('webhook rows (main-app spec 580)', () => {
  const row = (description: string) =>
    classifyBotEvent({ event: 'Webhook', description } as never);
  it('labels each kind of webhook row', () => {
    expect(row('Received webhook action from 203.0.113.9').label).toBe('Received');
    expect(row('Webhook stopBot refused from ::1: Webhook secret missing.')).toMatchObject({
      label: 'Refused',
      variant: 'warning',
    });
    expect(row('Webhook address viewed through the dashboard from ::1').label).toBe('UUID viewed');
    expect(row('Webhook address replaced through the dashboard').label).toBe('UUID replaced');
    expect(row('Webhook UUID viewed through API key (k1) from ::1').label).toBe('UUID viewed');
    expect(row('Webhook secret turned on through the dashboard from ::1').label).toBe('Secret required');
    expect(row('Webhook secret replaced through API key (k1)').label).toBe('Secret replaced');
  });
});
