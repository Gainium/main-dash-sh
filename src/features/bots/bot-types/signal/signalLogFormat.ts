/**
 * Pure formatting for the Signal Bot log and "last signal" displays.
 */
import type { VariantProps } from 'class-variance-authority';

import type { badgeVariants } from '@/components/ui/badge-variants';

type BadgeVariant = VariantProps<typeof badgeVariants>['variant'];

export const SIGNAL_OUTCOMES: {
  value: string;
  label: string;
  variant: BadgeVariant;
}[] = [
  { value: 'executed', label: 'Executed', variant: 'success' },
  { value: 'partial', label: 'Partial', variant: 'warning' },
  { value: 'noop', label: 'No action', variant: 'secondary' },
  { value: 'duplicate', label: 'Duplicate', variant: 'secondary' },
  { value: 'refused', label: 'Refused', variant: 'error' },
  { value: 'failed', label: 'Failed', variant: 'error' },
  { value: 'test', label: 'Test', variant: 'info' },
];

export const outcomeMeta = (outcome?: string | null) =>
  SIGNAL_OUTCOMES.find((o) => o.value === outcome);

/** Text colour matching the outcome badge, for inline text. */
export const outcomeTextClass = (outcome?: string | null): string => {
  switch (outcomeMeta(outcome)?.variant) {
    case 'success':
      return 'text-profit';
    case 'warning':
      return 'text-warning';
    case 'error':
      return 'text-loss';
    case 'info':
      return 'text-info';
    default:
      return 'text-muted-foreground';
  }
};

export const SIGNAL_ACTION_LABELS: Record<string, string> = {
  strategy: 'Strategy',
  enterLong: 'Enter long',
  exitLong: 'Exit long',
  enterShort: 'Enter short',
  exitShort: 'Exit short',
};

export const toMs = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (Number.isFinite(n)) return n;
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : parsed;
};

/** "4.2 s", "850 ms", "3.1 min". Empty when unknown. */
export const formatLag = (lagMs: number | null | undefined): string => {
  if (lagMs === null || lagMs === undefined || !Number.isFinite(lagMs)) {
    return '';
  }
  const abs = Math.abs(lagMs);
  if (abs < 1000) return `${Math.round(lagMs)} ms`;
  if (abs < 60_000) return `${(lagMs / 1000).toFixed(1)} s`;
  if (abs < 3_600_000) return `${(lagMs / 60_000).toFixed(1)} min`;
  return `${(lagMs / 3_600_000).toFixed(1)} h`;
};

/** True when the lag is over the bot's max signal age (0 = no limit). */
export const isLagOverLimit = (
  lagMs: number | null | undefined,
  maxSignalAgeSec: number | null | undefined
): boolean =>
  !!maxSignalAgeSec &&
  maxSignalAgeSec > 0 &&
  lagMs !== null &&
  lagMs !== undefined &&
  lagMs > maxSignalAgeSec * 1000;

/** "just now", "2m ago", "3h ago", "4d ago". */
export const formatAgo = (
  at: string | number | null | undefined,
  now: number = Date.now()
): string => {
  const ms = toMs(at);
  if (ms === null) return '';
  const diff = Math.max(0, now - ms);
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
};

/** The received payload, pretty-printed when it is JSON (it may be cut at 4 KB). */
export const prettyPayload = (raw: string | null | undefined): string => {
  if (!raw) return '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
};
