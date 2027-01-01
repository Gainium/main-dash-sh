import { adaptiveCloseCutText } from '@/lib/utils/adaptiveCloseCut';
import { AlertTriangle } from 'lucide-react';
import React from 'react';
import { Tooltip } from '../ui/tooltip';

/**
 * Warning icon for an order or deal that Adaptive Close closed for less than
 * intended. Renders nothing otherwise. A button, so the text is reachable by
 * tap, and the tap does not open the row or card behind it.
 */
export const AdaptiveCloseCutBadge: React.FC<{
  before?: number | null | undefined;
  after?: number | null | undefined;
}> = ({ before, after }) => {
  const text = adaptiveCloseCutText(before, after);
  if (!text) return null;
  return (
    <Tooltip tooltip={text} triggerClassName="shrink-0 leading-none">
      <button
        type="button"
        className="inline-flex text-warning"
        aria-label={text}
        data-testid="adaptive-close-cut"
        onClick={(e) => e.stopPropagation()}
      >
        <AlertTriangle className="size-3.5" aria-hidden />
      </button>
    </Tooltip>
  );
};
