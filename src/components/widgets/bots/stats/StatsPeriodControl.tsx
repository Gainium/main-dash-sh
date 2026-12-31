/** The period of the whole Stats tab: a menu, and arrows for calendar periods. */

import {
  CalendarRange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useState, type FC } from 'react';

import { Button } from '@/components/ui/button';
import { PeriodDatePicker } from '@/components/ui/PeriodDatePicker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

import {
  rangeTooltip,
  sinceLabel,
  windowTooltip,
} from './botWindowStatsViewModel';
import {
  calendarPeriod,
  canStep,
  customPeriod,
  isDated,
  periodLabel,
  pickerDayOf,
  pickerValue,
  stepPeriod,
  type CalendarUnit,
  type StatsPeriod,
} from './statsPeriod';

const UNITS: Array<[CalendarUnit, string]> = [
  ['day', 'Today'],
  ['week', 'This week'],
  ['month', 'This month'],
  ['year', 'This year'],
];

export interface StatsPeriodControlProps {
  value: StatsPeriod;
  onChange: (value: StatsPeriod) => void;
  /** When a settings change last reset the bot's statistics. */
  resetAt: number | null;
  /** The bot's creation, null when unknown. */
  created: number | null;
  timeZone: string;
}

export const StatsPeriodControl: FC<StatsPeriodControlProps> = ({
  value,
  onChange,
  resetAt,
  created,
  timeZone,
}) => {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const now = Date.now();
  const limits = { created, now, timeZone };
  const since = resetAt === null ? null : sinceLabel(resetAt);

  const pick = (next: StatsPeriod) => {
    onChange(next);
    setOpen(false);
  };
  const row = (label: string, selected: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className="flex w-full items-center justify-between gap-md rounded-sm px-sm py-1.5 text-left text-sm transition-colors hover:bg-muted"
    >
      {label}
      {selected && <Check className="h-3.5 w-3.5 text-primary" />}
    </button>
  );
  const arrow = (by: 1 | -1) =>
    isDated(value) &&
    value.kind !== 'day' &&
    value.kind !== 'custom' && (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        aria-label={`${by === 1 ? 'Next' : 'Previous'} ${value.kind}`}
        disabled={!canStep(value, by, limits)}
        onClick={() => onChange(stepPeriod(value, by))}
      >
        {by === 1 ? (
          <ChevronRight className="h-4 w-4" />
        ) : (
          <ChevronLeft className="h-4 w-4" />
        )}
      </Button>
    );

  return (
    <div className="flex items-center justify-end gap-xs">
      {arrow(-1)}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setPicking(false);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Statistics period"
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-md bg-card px-2 text-xs font-medium tabular-nums text-foreground shadow-sm transition-colors hover:bg-card/80',
              open && 'ring-1 ring-border'
            )}
          >
            <CalendarRange className="h-3.5 w-3.5 opacity-70" />
            <span>
              {isDated(value)
                ? periodLabel(value)
                : value.kind === 'since' && since
                  ? since
                  : 'Lifetime'}
            </span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-auto p-0">
          {picking ? (
            <PeriodDatePicker
              value={value.kind === 'custom' ? pickerValue(value) : null}
              presets={[]}
              maxDate={pickerDayOf(now, timeZone)}
              minDate={
                created === null ? undefined : pickerDayOf(created, timeZone)
              }
              onApply={(v) => pick(customPeriod(v))}
              onReset={() => pick({ kind: 'lifetime' })}
            />
          ) : (
            <div className="flex min-w-44 flex-col p-1">
              {row('Lifetime', value.kind === 'lifetime', () =>
                pick({ kind: 'lifetime' })
              )}
              {since &&
                row(since, value.kind === 'since', () =>
                  pick({ kind: 'since' })
                )}
              {UNITS.map(([unit, label]) => {
                const current = calendarPeriod(unit, now, timeZone);
                return row(
                  label,
                  value.kind === unit && value.first === current.first,
                  () => pick(current)
                );
              })}
              {row('Custom range', value.kind === 'custom', () =>
                setPicking(true)
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {arrow(1)}
      <Tooltip
        tooltip={
          isDated(value)
            ? rangeTooltip(timeZone)
            : windowTooltip(value.kind, resetAt)
        }
        side="bottom"
      >
        <InfoIcon className="h-3.5 w-3.5 text-muted-foreground" />
      </Tooltip>
    </div>
  );
};
