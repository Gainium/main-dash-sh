/**
 * Formatting shared by the events-style feeds (bot Events, Signal history):
 * the variant text colours and the time labels.
 */
import type { EventVariant } from '@/lib/botEventTaxonomy';

/** Text colour per taxonomy variant, matching the timeline's label colours. */
export const VARIANT_TEXT: Record<EventVariant, string> = {
  default: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-destructive',
  info: 'text-primary',
  profit: 'text-profit',
  loss: 'text-loss',
};

const formatDayWithSuffix = (day: number): string => {
  if (day >= 11 && day <= 13) {
    return `${day}th`;
  }
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
};

const toDate = (created: string | number) => new Date(created);

/** "Just now", "5m ago", "3h ago", "2d ago", else the date. */
export const formatEventTime = (created: string | number): string => {
  const date = toDate(created);
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString();
};

/** "Dec 2nd" (the year only when older than a year). */
export const formatEventDateLabel = (created: string | number): string => {
  const date = toDate(created);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const month = date.toLocaleString('default', { month: 'short' });
  const dayWithSuffix = formatDayWithSuffix(date.getDate());
  // Only surface the year when the event is more than a year old; for
  // current events the year is just noise.
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  if (date < oneYearAgo) {
    const year = date.getFullYear().toString().slice(-2);
    return `${month} ${dayWithSuffix}, ${year}`;
  }
  return `${month} ${dayWithSuffix}`;
};

/** "14:05" (24 h). */
export const formatEventTimeLabel = (created: string | number): string => {
  const date = toDate(created);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

/** "Dec 2, 14:05:09" — the table's Time column. */
export const formatEventDateTime = (created: string | number): string => {
  const date = toDate(created);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

