/* eslint-disable react-refresh/only-export-components */
import React, { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { BotTypesEnum } from '@/types';

// Bot list extensions — name-cell badges and extra columns for the bot
// tables. Unregistered (the default) ⇒ nothing renders and no column is
// added.

// ---------------------------------------------------------------------
// Name badges
// ---------------------------------------------------------------------

export interface BotNameBadgeProps {
  botId: string;
  botType: BotTypesEnum;
}

const badges: Array<{
  key: string;
  Component: React.ComponentType<BotNameBadgeProps>;
}> = [];

/** Register (or replace, by `key`) a badge rendered after a bot's name. */
export function registerBotNameBadge(
  key: string,
  Component: React.ComponentType<BotNameBadgeProps>
): void {
  const index = badges.findIndex((b) => b.key === key);
  if (index >= 0) badges[index] = { key, Component };
  else badges.push({ key, Component });
}

/** Every registered badge for one bot. */
export const BotNameBadges: React.FC<BotNameBadgeProps> = (props) => {
  if (badges.length === 0) return null;
  return (
    <>
      {badges.map(({ key, Component }) => (
        <Component key={key} {...props} />
      ))}
    </>
  );
};

// ---------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------

export interface BotListColumn {
  /** Column id; also its key in the table's saved visibility. */
  id: string;
  /** Header text (upper case, like the built-in columns). */
  header: string;
  /** Header tooltip. */
  description?: string;
  /** Bot types whose list offers this column. */
  botTypes: readonly BotTypesEnum[];
  /**
   * Hook returning the cell value for a bot id, or `null` while the column
   * is unavailable (it is then left out). Registered once at boot and called
   * on every render of every list page, so it must obey the rules of hooks.
   * The value is what the column's filter lists and matches.
   */
  useValue: (botType: BotTypesEnum) => ((botId: string) => string) | null;
  /** Cell renderer; defaults to the value as text. */
  Cell?: React.ComponentType<{ value: string; botId: string }>;
  size?: number;
}

const columns: BotListColumn[] = [];

/** Register (or replace, by `id`) a bot list column. Call at boot. */
export function registerBotListColumn(column: BotListColumn): void {
  const index = columns.findIndex((c) => c.id === column.id);
  if (index >= 0) columns[index] = column;
  else columns.push(column);
}

/**
 * Visibility defaults for the registered columns: every one starts hidden
 * (the user turns it on from the Columns menu).
 */
export function botListColumnsHiddenByDefault(
  botType: BotTypesEnum
): Record<string, boolean> {
  return Object.fromEntries(
    columns.filter((c) => c.botTypes.includes(botType)).map((c) => [c.id, false])
  );
}

/**
 * Column definitions for the registered columns available on this list,
 * filterable as a value list. `getId` reads the bot id of a row.
 */
export function useBotListColumns<T>(
  botType: BotTypesEnum,
  getId: (row: T) => string
): ColumnDef<T>[] {
  const getters = columns.map((column) =>
    // Registered once at boot — stable order, so a fixed hook list.
    column.useValue(botType)
  );
  const getIdRef = React.useRef(getId);
  getIdRef.current = getId;
  return useMemo(
    () =>
      columns.flatMap((column, i): ColumnDef<T>[] => {
        const value = getters[i];
        if (!value || !column.botTypes.includes(botType)) return [];
        const read = (row: T) => value(getIdRef.current(row));
        const Cell = column.Cell;
        return [
          {
            id: column.id,
            accessorFn: read,
            header: column.header,
            ...(column.size ? { size: column.size } : {}),
            meta: {
              filterType: 'array',
              getFilterValue: (row: unknown) => read(row as T),
              ...(column.description
                ? { description: column.description }
                : {}),
            },
            cell: ({ row }) => {
              const v = read(row.original);
              return Cell ? (
                <Cell value={v} botId={getIdRef.current(row.original)} />
              ) : (
                <span>{v}</span>
              );
            },
            getGroupingValue: read,
          },
        ];
      }),
    // The getters change identity exactly when their data changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [botType, ...getters]
  );
}
