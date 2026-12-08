/**
 * Settings → Beta programs (main-app spec 395): the betas the user is in, each
 * with Leave. Leaving the beta group (Alpha) cannot be undone by the user.
 */
import { FlaskConical } from 'lucide-react';
import React from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import EmptyState from '@/components/ui/empty-state';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { useBetaProgram, useLeaveBeta } from '@/hooks/useBetaProgram';
import { toast } from '@/lib/toast';

type Row = { key: string; label: string; tooltip: string };

export const BetaProgramsSettings: React.FC = () => {
  const { program } = useBetaProgram();
  const leave = useLeaveBeta(['signalBotsAccess']);
  const [confirm, setConfirm] = React.useState<Row | null>(null);

  const rows: Row[] = [
    ...(program?.alpha
      ? [
          {
            key: 'alpha',
            label: 'Beta group',
            tooltip:
              'Early access to every new feature in beta, live trading included. Once you leave, only the Gainium team can add you back.',
          },
        ]
      : []),
    ...(program?.features ?? [])
      .filter((f) => f.status === 'beta' && f.via === 'tag')
      .map((f) => ({
        key: f.key,
        label: f.label,
        tooltip: f.liveAllowed
          ? `You are testing ${f.label}.`
          : `You are testing ${f.label} in paper trading. You can join again from the feature's page.`,
      })),
  ];
  if (rows.length === 0) {
    return program ? (
      <EmptyState
        icon={<FlaskConical className="h-8 w-8" />}
        title="You are not in any beta program"
      />
    ) : null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Beta programs</CardTitle>
      </CardHeader>
      <CardContent className="space-y-sm">
        {rows.map((r) => (
          <div
            key={r.key}
            className="flex items-center justify-between gap-md"
            data-testid={`beta-row-${r.key}`}
          >
            <div className="flex items-center gap-xs text-sm">
              {r.label}
              <Tooltip tooltip={r.tooltip}>
                <InfoIcon />
              </Tooltip>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={leave.isPending}
              onClick={() => setConfirm(r)}
            >
              Leave
            </Button>
          </div>
        ))}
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
