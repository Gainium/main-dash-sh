/**
 * Main-app spec 430: whether a grid is trailing, and how far. `↑3` is three
 * moves up, `↓2` two levels added below the start (on futures, two moves down); amber once a direction has
 * stopped (limit, exchange minimum, or not enough free balance).
 */
import { ArrowDown, ArrowUp } from 'lucide-react';
import React from 'react';

import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { gridTrailingSummary, gridTrailingTooltip, type TrailingBot } from '@/utils/bots/grid/trailing';

export const GridTrailingChip: React.FC<{
  bot: TrailingBot;
  quoteAsset?: string | undefined;
  className?: string;
}> = ({ bot, quoteAsset, className }) => {
  const t = gridTrailingSummary(bot);
  if (!t) return null;
  const part = (dir: 'up' | 'down', n: number) => {
    const stopped = t.stopped?.dir === dir;
    const Icon = dir === 'up' ? ArrowUp : ArrowDown;
    return (
      <span
        key={dir}
        className={cn(
          'inline-flex items-center tabular-nums',
          stopped ? 'text-amber-500' : n > 0 ? 'text-foreground' : 'text-muted-foreground'
        )}
      >
        <Icon className="h-3 w-3" />
        {n}
      </span>
    );
  };
  return (
    <Tooltip tooltip={gridTrailingTooltip(bot, quoteAsset)}>
      <span
        data-testid="grid-trailing-chip"
        className={cn(
          'inline-flex items-center gap-1 rounded-sm border border-border px-1 text-xs font-medium',
          className
        )}
      >
        {t.up && part('up', t.movesUp)}
        {t.down && part('down', t.downCount)}
      </span>
    </Tooltip>
  );
};
