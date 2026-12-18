/**
 * An activity row as a timeline card — the one mapping every event timeline
 * uses (bot / deal Events, Signal Bot log, Trades fills).
 */
import type { TimelineItem } from '@/components/ui/timeline';
import { hasActivityDetails } from '@/lib/activityEvents';
import {
  ActivityDetails,
  ActivityFooter,
  ActivityLabel,
  ActivityPair,
  type ActivityRow,
} from './ActivityEvent';

/** "08:25" in the given zone (the browser's when none). */
export const activityTimeLabel = (
  created: string | number,
  timeZone?: string
): string => {
  const date = new Date(created);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  });
};

/** "Dec 18" in the given zone (the browser's when none). */
export const activityDateLabel = (
  created: string | number,
  timeZone?: string
): string => {
  const date = new Date(created);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  });
};

/** An event as a timeline card. */
export const activityTimelineItem = (
  row: ActivityRow,
  timeZone?: string
): TimelineItem => {
  const Icon = row.icon;
  const time = activityTimeLabel(row.created, timeZone);
  const date = activityDateLabel(row.created, timeZone);
  const pair = <ActivityPair row={row} />;
  const hasPair = !!(row.symbol || (row.baseAsset && row.quoteAsset));
  const footerEmpty =
    !row.bot && !row.exchangeUUID && !row.ids?.length && !row.details;
  return {
    id: row.id,
    title: row.title,
    timestamp: time,
    ...(date ? { date } : {}),
    ...(time ? { time } : {}),
    icon: <Icon className="h-full w-full" />,
    variant: row.variant,
    ...(row.label ? { titleAddon: <ActivityLabel row={row} /> } : {}),
    ...(hasPair ? { badge: pair } : {}),
    ...(hasActivityDetails(row)
      ? { content: <ActivityDetails row={row} /> }
      : {}),
    ...(footerEmpty ? {} : { metadata: <ActivityFooter row={row} /> }),
    ...(row.muted ? { className: 'opacity-70' } : {}),
  };
};
