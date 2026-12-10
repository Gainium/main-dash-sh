/**
 * Settings → Beta programs (main-app spec 395): every beta the user can see,
 * with what it does, its docs, a button to try it, and Join / Leave. Hidden
 * betas only reach this list for users already in them (the server filters).
 * Leaving the beta group (Alpha) cannot be undone by the user.
 */
import { AlertTriangle, ExternalLink, FlaskConical } from 'lucide-react';
import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import EmptyState from '@/components/ui/empty-state';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import {
  useBetaProgram,
  useJoinBeta,
  useLeaveBeta,
  type BetaFeatureState,
} from '@/hooks/useBetaProgram';
import { usePaperContext } from '@/hooks/usePaperContext';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** Feature access queries a join or leave must refresh. */
const REFRESH_KEYS = ['signalBotsAccess'];

type LeaveTarget = { key: string; label: string };

const FeatureRow: React.FC<{
  feature: BetaFeatureState;
  busy: boolean;
  /** Opened from a beta link for this feature: scrolled to and marked. */
  focused?: boolean;
  onJoin: (f: BetaFeatureState) => void;
  onLeave: (t: LeaveTarget) => void;
  onTry: (f: BetaFeatureState) => void;
}> = ({ feature: f, busy, focused, onJoin, onLeave, onTry }) => (
  <div
    id={`beta-${f.key}`}
    className={cn(
      'flex scroll-mt-24 flex-col gap-sm border-b border-border py-md last:border-b-0 md:flex-row md:items-start md:justify-between',
      focused && '-mx-sm rounded-md bg-primary/10 px-sm ring-1 ring-primary'
    )}
    data-testid={`beta-row-${f.key}`}
  >
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-xs text-sm font-medium">
        {f.label}
        {f.via === 'tag' && <Badge variant="success">Joined</Badge>}
        {f.via === 'alpha' && (
          <Tooltip tooltip="Included with your beta group, live trading included.">
            <Badge variant="secondary">Beta group</Badge>
          </Tooltip>
        )}
        {f.paperOnly && f.via !== 'alpha' && (
          <Tooltip tooltip="During the beta it runs in paper trading only.">
            <Badge variant="outline">Paper only</Badge>
          </Tooltip>
        )}
      </div>
      {f.description && (
        <p className="text-sm text-muted-foreground">{f.description}</p>
      )}
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-xs">
      {f.docsUrl && (
        <Button variant="ghost" size="sm" asChild>
          <a href={f.docsUrl} target="_blank" rel="noopener noreferrer">
            Docs
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      )}
      {f.access && f.tryUrl && (
        <Button size="sm" onClick={() => onTry(f)}>
          {f.tryLabel || 'Try it'}
        </Button>
      )}
      {!f.access && f.selfServe && (
        <Button size="sm" disabled={busy} onClick={() => onJoin(f)}>
          Join beta
        </Button>
      )}
      {f.via === 'tag' && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => onLeave({ key: f.key, label: f.label })}
        >
          Leave
        </Button>
      )}
    </div>
  </div>
);

export const BetaProgramsSettings: React.FC = () => {
  const { program } = useBetaProgram();
  const join = useJoinBeta(REFRESH_KEYS);
  const leave = useLeaveBeta(REFRESH_KEYS);
  const navigate = useNavigate();
  const { isLiveTrading, setLiveTrading } = usePaperContext();
  const [confirm, setConfirm] = React.useState<LeaveTarget | null>(null);
  const [params] = useSearchParams();
  const focusKey = params.get('beta');
  const loaded = !!program;
  React.useEffect(() => {
    if (!loaded || !focusKey) return;
    document
      .getElementById(`beta-${focusKey}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [loaded, focusKey]);

  if (!program) return null;
  const features = program.features.filter((f) => f.status === 'beta');
  if (features.length === 0 && !program.alpha) {
    return (
      <EmptyState
        icon={<FlaskConical className="h-8 w-8" />}
        title="No beta programs open right now"
      />
    );
  }

  // A paper-only tester trying the feature from live lands in paper.
  const toPaperIfNeeded = (f: BetaFeatureState) => {
    if (isLiveTrading && f.paperOnly && f.via !== 'alpha') setLiveTrading(false);
  };

  const onTry = (f: BetaFeatureState) => {
    toPaperIfNeeded(f);
    if (f.tryUrl) navigate(f.tryUrl);
  };

  const onJoin = (f: BetaFeatureState) =>
    join.mutate(f.key, {
      onSuccess: () => {
        toPaperIfNeeded(f);
        toast.success(`You joined the ${f.label} beta`);
      },
      onError: (e) => toast.error((e as Error).message),
    });

  const busy = join.isPending || leave.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Beta programs</CardTitle>
      </CardHeader>
      <CardContent className="space-y-md">
        <div
          role="note"
          className="flex items-center gap-sm rounded-lg border border-warning/50 bg-warning/10 p-sm text-sm"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
          <span>
            Beta features are not fully tested. Use caution and try them in
            paper trading first.
          </span>
        </div>
        <div>
          {features.map((f) => (
            <FeatureRow
              key={f.key}
              feature={f}
              busy={busy}
              focused={f.key === focusKey}
              onJoin={onJoin}
              onLeave={setConfirm}
              onTry={onTry}
            />
          ))}
        </div>
        {program.alpha && (
          <div
            className="flex items-center justify-between gap-md border-t border-border pt-md"
            data-testid="beta-row-alpha"
          >
            <div className="flex items-center gap-xs text-sm font-medium">
              Beta group
              <Tooltip tooltip="Early access to every new feature in beta, live trading included. Once you leave, only the Gainium team can add you back.">
                <InfoIcon />
              </Tooltip>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setConfirm({ key: 'alpha', label: 'the beta group' })}
            >
              Leave
            </Button>
          </div>
        )}
      </CardContent>
      <ConfirmationDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm ? `Leave ${confirm.label}?` : ''}
        description={
          confirm?.key === 'alpha'
            ? 'This cannot be undone from your account.'
            : 'Bots already running keep running.'
        }
        confirmText="Leave"
        variant="destructive"
        onConfirm={() => {
          const r = confirm;
          setConfirm(null);
          if (!r) return;
          leave.mutate(r.key, {
            onSuccess: () => toast.success(`You left ${r.label}`),
            onError: (e) => toast.error((e as Error).message),
          });
        }}
      />
    </Card>
  );
};

export default BetaProgramsSettings;
