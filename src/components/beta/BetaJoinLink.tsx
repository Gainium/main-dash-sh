/**
 * Self-serve feature betas (main-app spec 395): what a public beta feature
 * shows in place of its control to a user who has not joined it — its usual
 * label with a Beta chip, linking to that beta's card in Settings → Beta
 * programs, where the user reads what it is and joins.
 */
import { FlaskConical } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';

import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export const betaProgramsPath = (key: string) =>
  `/settings/beta-programs?beta=${encodeURIComponent(key)}`;

export const BetaChip: React.FC<{ className?: string }> = ({ className }) => (
  <span
    className={cn(
      'inline-flex items-center gap-0.5 rounded-sm border border-border px-1 text-xs font-medium text-muted-foreground no-underline',
      className
    )}
  >
    <FlaskConical className="h-3 w-3" />
    Beta
  </span>
);

export const BetaJoinLink: React.FC<{
  featureKey: string;
  label: string;
  className?: string;
}> = ({ featureKey, label, className }) => (
  <Tooltip tooltip={`${label} is in beta. Join it in Settings → Beta programs to use it.`}>
    <Link
      to={betaProgramsPath(featureKey)}
      className={cn(
        'inline-flex items-center gap-1 transition-colors hover:text-foreground',
        className
      )}
    >
      <span className="underline">{label}</span>
      <BetaChip />
    </Link>
  </Tooltip>
);
