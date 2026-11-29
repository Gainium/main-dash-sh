import React, { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'

import { Tooltip } from '@/components/ui/tooltip'
import { useComboBots } from '@/hooks/useComboBots'
import { useDcaBots } from '@/hooks/useDcaBots'
import {
  opposingSpotBotSubType,
  opposingSpotBotWarnings,
} from '@/utils/bots/opposingSpotBot'

/**
 * Non-blocking save-time notice: another spot DCA/combo bot of the user trades
 * the opposite direction on one of this bot's pairs on the same exchange
 * account. One line on screen; the full warning lives in the tooltip.
 */
export const OpposingSpotBotNotice = React.memo(function OpposingSpotBotNotice({
  botId,
  exchangeUUID,
  pairs,
  strategy,
  active,
}: {
  botId?: string | null
  exchangeUUID?: string | null
  pairs: string[]
  strategy?: string | null
  /** Spot DCA/combo, not a terminal deal. */
  active: boolean
}) {
  const enabled = active && !!exchangeUUID && pairs.length > 0
  const { bots: dcaBots } = useDcaBots(undefined, enabled)
  const { bots: comboBots } = useComboBots(undefined, enabled)
  const warnings = useMemo(
    () =>
      enabled
        ? opposingSpotBotWarnings({
            botId: botId ?? null,
            exchangeUUID: exchangeUUID ?? null,
            pairs,
            strategy: strategy ?? null,
            bots: [...dcaBots, ...comboBots],
          })
        : [],
    [enabled, botId, exchangeUUID, pairs, strategy, dcaBots, comboBots],
  )
  if (!warnings.length) {
    return null
  }
  return (
    <Tooltip
      tooltip={warnings.map((w) => w.message).join('\n\n')}
      triggerClassName='block'
    >
      <div
        className='flex items-center gap-xs px-1 text-xs text-warning'
        data-testid='opposing-spot-bot-notice'
        role='status'
      >
        <AlertTriangle className='h-3.5 w-3.5 shrink-0' />
        <span className='truncate'>
          {opposingSpotBotSubType}: {warnings.map((w) => w.symbol).join(', ')}
        </span>
      </div>
    </Tooltip>
  )
})
