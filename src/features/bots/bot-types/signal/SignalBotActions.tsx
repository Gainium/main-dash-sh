/**
 * Start / stop / edit / delete for a Signal Bot. Status and delete reuse the
 * hedge DCA operations with the container id (main-app spec 347 §API
 * contract), so the legs start and stop together.
 */
import { Pencil, Play, Square, Trash2 } from 'lucide-react';
import React from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useBotDelete, useBotStatusToggle } from '@/hooks/useBotMutations';
import { invalidateSignalBotCaches } from '@/hooks/useSignalBots';
import { Tooltip } from '@/components/ui/tooltip';
import { useIsReadOnly } from '@/lib/demoMode';
import { BotTypesEnum, CloseDCATypeEnum } from '@/types';
import type { SignalBot } from '@/types/signalBot';

import { isSignalBotRunning } from './signalBotStatus';
import { SIGNAL_TOOLTIPS } from './signalTooltips';

export const SignalBotActions: React.FC<{
  bot: SignalBot;
  size?: 'sm' | 'default';
  /** Navigate here after a delete (e.g. the list, from the bot page). */
  afterDelete?: string;
}> = ({ bot, size = 'sm', afterDelete }) => {
  const navigate = useNavigate();
  const readOnly = useIsReadOnly();
  const toggle = useBotStatusToggle(BotTypesEnum.hedgeDca);
  const remove = useBotDelete();
  const [stopOpen, setStopOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const running = isSignalBotRunning(bot);
  const busy = toggle.isPending || remove.isPending;

  if (readOnly) return null;

  const setStatus = (
    status: 'open' | 'closed',
    closeType?: CloseDCATypeEnum
  ) =>
    toggle.mutate(
      { id: bot._id, status, ...(closeType ? { closeType } : {}) },
      { onSettled: () => invalidateSignalBotCaches() }
    );

  const stop = (closeType: CloseDCATypeEnum) => {
    setStopOpen(false);
    setStatus('closed', closeType);
  };

  const stopPropagation = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <div className="flex items-center gap-xs" onClick={stopPropagation}>
      {running ? (
        <Tooltip tooltip={SIGNAL_TOOLTIPS.stop}>
          <Button
            type="button"
            size={size}
            variant="outline"
            disabled={busy}
            onClick={() => setStopOpen(true)}
            data-testid="signal-stop"
          >
            <Square className="h-4 w-4" />
            Stop
          </Button>
        </Tooltip>
      ) : (
        <Tooltip tooltip={SIGNAL_TOOLTIPS.start}>
          <Button
            type="button"
            size={size}
            variant="outline"
            disabled={busy || bot.status === 'archive'}
            onClick={() => setStatus('open')}
            data-testid="signal-start"
          >
            <Play className="h-4 w-4" />
            Start
          </Button>
        </Tooltip>
      )}
      <Tooltip tooltip={SIGNAL_TOOLTIPS.edit}>
        <Button
          type="button"
          size={size}
          variant="ghost"
          aria-label="Edit bot"
          onClick={() => navigate(`/signal/edit/${bot._id}`)}
          data-testid="signal-edit"
        >
          <Pencil className="h-4 w-4" />
        </Button>
      </Tooltip>
      <Tooltip tooltip={SIGNAL_TOOLTIPS.delete}>
        <Button
          type="button"
          size={size}
          variant="ghost"
          aria-label="Delete bot"
          disabled={busy}
          onClick={() => setDeleteOpen(true)}
          data-testid="signal-delete"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </Tooltip>

      <Dialog open={stopOpen} onOpenChange={setStopOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Stop the bot</DialogTitle>
          </DialogHeader>
          <DialogFooter className="flex flex-wrap gap-xs">
            <Tooltip tooltip={SIGNAL_TOOLTIPS.stopLeave}>
              <Button
                type="button"
                variant="outline"
                onClick={() => stop(CloseDCATypeEnum.leave)}
              >
                Leave deals open
              </Button>
            </Tooltip>
            <Tooltip tooltip={SIGNAL_TOOLTIPS.stopClose}>
              <Button
                type="button"
                variant="destructive"
                onClick={() => stop(CloseDCATypeEnum.closeByMarket)}
              >
                Close deals at market
              </Button>
            </Tooltip>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete Signal Bot"
        description="This cannot be undone."
        confirmText="Delete"
        variant="destructive"
        onConfirm={() =>
          remove.mutate(
            { id: bot._id, type: BotTypesEnum.hedgeDca },
            {
              onSettled: () => invalidateSignalBotCaches(),
              onSuccess: () => {
                if (afterDelete) navigate(afterDelete);
              },
            }
          )
        }
      />
    </div>
  );
};

export default SignalBotActions;
