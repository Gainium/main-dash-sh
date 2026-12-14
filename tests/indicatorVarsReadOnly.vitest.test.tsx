/**
 * Runner note: run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/indicatorVarsReadOnly.vitest.test.tsx`.
 *
 * 1. The chart draws what the engine evaluates. The bot form writes the saved
 *    literals of its indicators to the chart store on every update; a field
 *    bound to a global variable must still reach the chart as the variable's
 *    value (an ATH threshold saved as 80, bound to a variable of 50, draws 50).
 * 2. A bot's settings view before its Edit is pressed: an indicator row only
 *    opens to show its settings; nothing in it can be changed or removed.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const formContext = vi.hoisted(() => ({ value: { isReadOnly: true } as { isReadOnly: boolean } | undefined }));

vi.mock('@/contexts/bots/form/BotFormProvider', () => ({
  useOptionalBotFormContext: () => formContext.value,
  useOptionalBotFormBinding: () => null,
}));
vi.mock('@/hooks/bots/global-variables/useIndicatorVarValues', () => ({
  useIndicatorVarValues: () => (i: unknown) => i,
}));
vi.mock('@/hooks/bots/useIndicatorChartToggle', () => ({
  useIndicatorChartToggle: () => undefined,
}));
vi.mock('@/hooks/bots/useIndicatorSource', () => ({
  useIndicatorSource: () => null,
}));

import { IndicatorList } from '@/components/indicators/IndicatorList';
import { createIndicatorStore } from '@/stores/indicatorStore';
import { IndicatorEnum, StrategyEnum } from '@/types';
import type { IndicatorConfig } from '@/types/indicators/indicators';

const ath = {
  uuid: 'ath-1',
  type: IndicatorEnum.ath,
  indicatorValue: '80',
  indicatorCondition: 'gt',
  indicatorInterval: '4h',
  indicatorAction: 'startDeal',
  indicatorLength: 14,
  athLookback: 2190,
  groupId: 'g1',
} as unknown as IndicatorConfig;

afterEach(cleanup);

describe('chart store resolves global-variable bindings', () => {
  it('draws the variable value, not the saved literal', async () => {
    const store = createIndicatorStore();
    store.setChartIndicatorsContext({
      useStartDealIndicators: true,
      strategy: StrategyEnum.short,
      chartInterval: '240',
      indicatorGroupsToUse: ['g1'],
    });
    store.setIndicators([ath]);
    const before = JSON.stringify(store.getChartIndicators());
    expect(before).toContain('-80');

    store.setIndicatorResolver((i) =>
      i.uuid === 'ath-1' ? ({ ...i, indicatorValue: '50' } as IndicatorConfig) : i
    );
    // The form writes its raw literals again (any keystroke): still resolved.
    store.setIndicators([{ ...ath }]);
    const after = JSON.stringify(store.getChartIndicators());
    expect(after).toContain('-50');
    expect(after).not.toContain('-80');

    let notified = '';
    store.subscribe((c) => (notified = JSON.stringify(c)));
    expect(notified).toContain('-50');

    store.setIndicatorResolver(null);
    expect(JSON.stringify(store.getChartIndicators())).toContain('-80');
  });
});

describe('IndicatorList in a read-only bot form', () => {
  const props = {
    indicators: [ath],
    onRemove: vi.fn(),
    onSelectType: vi.fn(),
    onApplyEdgeSetting: vi.fn(),
    renderExtras: () => <input aria-label="Lookback" defaultValue="2190" />,
  };

  it('only expands, with every field disabled and no change actions', () => {
    formContext.value = { isReadOnly: true };
    render(<IndicatorList {...props} />);
    expect(screen.queryByRole('button', { name: /edit/i })).toBeNull();
    expect(screen.queryByLabelText('Remove indicator')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /show settings/i }));
    expect(screen.getByRole('button', { name: /hide settings/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /change indicator/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^done$/i })).toBeNull();
    const lookback = screen.getByLabelText('Lookback') as HTMLInputElement;
    expect(lookback.matches(':disabled')).toBe(true);
  });

  it('stays editable once the bot is being edited', () => {
    formContext.value = { isReadOnly: false };
    render(<IndicatorList {...props} />);
    expect(screen.getByLabelText('Remove indicator')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect(screen.getByRole('button', { name: /change indicator/i })).toBeTruthy();
    const lookback = screen.getByLabelText('Lookback') as HTMLInputElement;
    expect(lookback.matches(':disabled')).toBe(false);
  });

  it('is editable outside a bot form (no provider)', () => {
    formContext.value = undefined;
    render(<IndicatorList {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect((screen.getByLabelText('Lookback') as HTMLInputElement).matches(':disabled')).toBe(false);
  });
});
