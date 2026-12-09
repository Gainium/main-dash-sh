import { describe, test, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
  botListColumnsHiddenByDefault,
  registerBotListColumn,
  useBotListColumns,
} from '@/lib/extensions/botListExtensions';
import {
  useTablePreferences,
  useTablePreferencesStore,
} from '@/stores/tablePreferencesStore';
import { BotTypesEnum } from '@/types';

// Host-registered bot list columns replace the old toolbar filter toggles:
// a registered column is offered on its bot types, starts hidden, and is
// filterable by its value.

describe('registered bot list columns', () => {
  registerBotListColumn({
    id: 'testCol',
    header: 'TEST',
    botTypes: [BotTypesEnum.dca],
    useValue: () => (botId: string) => (botId === 'a' ? 'On' : 'Off'),
  });

  test('offered on its bot types, filterable by value', () => {
    const { result } = renderHook(() =>
      useBotListColumns<{ id: string }>(BotTypesEnum.dca, (b) => b.id)
    );
    const col = result.current.find((c) => c.id === 'testCol');
    expect(col).toBeDefined();
    const meta = col!.meta as {
      filterType: string;
      getFilterValue: (row: unknown) => string;
    };
    expect(meta.filterType).toBe('array');
    expect(meta.getFilterValue({ id: 'a' })).toBe('On');
    expect(meta.getFilterValue({ id: 'b' })).toBe('Off');
  });

  test('absent on other bot types', () => {
    const { result } = renderHook(() =>
      useBotListColumns<{ id: string }>(BotTypesEnum.combo, (b) => b.id)
    );
    expect(result.current.find((c) => c.id === 'testCol')).toBeUndefined();
  });

  test('hidden by default', () => {
    expect(botListColumnsHiddenByDefault(BotTypesEnum.dca).testCol).toBe(false);
    expect(botListColumnsHiddenByDefault(BotTypesEnum.combo).testCol).toBe(
      undefined
    );
  });

  test('a saved visibility from before the column existed keeps it hidden', () => {
    useTablePreferencesStore
      .getState()
      .setColumnVisibility('reg-cols-test', { botId: true });
    const { result } = renderHook(() =>
      useTablePreferences(
        'reg-cols-test',
        [],
        { testCol: false, botId: false },
        25,
        'table'
      )
    );
    // Saved choice wins; the newer column's default fills the gap.
    expect(result.current.columnVisibility).toEqual({
      testCol: false,
      botId: true,
    });
  });
});
