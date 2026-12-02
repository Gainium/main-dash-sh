/**
 * Read-only view of a Signal Bot's own settings (the "Signal" sub-tab of the
 * drawer's Settings tab, in the place of the hedge bot's shared settings):
 * the signal behaviour switches and the max signal age. The rest — size,
 * entry type, TP/SL, leverage — is each side's settings (Long / Short tabs).
 */
import React from 'react';

import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import type { SignalListBot } from '@/types/signalBot';

import { SIGNAL_TOOLTIPS } from '../signalTooltips';

const Row: React.FC<{
  label: string;
  tooltip: string;
  value: React.ReactNode;
}> = ({ label, tooltip, value }) => (
  <div className="flex items-center justify-between rounded-lg bg-muted p-sm">
    <span className="flex items-center gap-1 text-sm text-muted-foreground">
      {label}
      <Tooltip tooltip={tooltip}>
        <InfoIcon />
      </Tooltip>
    </span>
    <span className="text-sm font-semibold">{value}</span>
  </div>
);

const onOff = (value: boolean | undefined) => (value ? 'On' : 'Off');

export const SignalSettingsCard: React.FC<{
  settings: SignalListBot['signalSettings'];
}> = ({ settings }) => {
  const s = settings ?? {};
  const maxAge = Number(s.maxSignalAgeSec ?? 0);
  return (
    <div className="space-y-2" data-testid="signal-settings-card">
      <Row
        label="Allow short"
        tooltip={SIGNAL_TOOLTIPS.allowShort}
        value={onOff(s.allowShort)}
      />
      <Row
        label="Reverse on opposite enter"
        tooltip={SIGNAL_TOOLTIPS.reverseOnOpposite}
        value={onOff(s.reverseOnOpposite)}
      />
      <Row
        label="Open when strategy already in a position"
        tooltip={SIGNAL_TOOLTIPS.openOnReconcile}
        value={onOff(s.openOnReconcile)}
      />
      <Row
        label="Size from signal"
        tooltip={SIGNAL_TOOLTIPS.sizeFromSignal}
        value={onOff(s.sizeFromSignal)}
      />
      <Row
        label="Max signal age"
        tooltip={SIGNAL_TOOLTIPS.maxSignalAge}
        value={maxAge > 0 ? `${maxAge} s` : 'No limit'}
      />
    </div>
  );
};

export default SignalSettingsCard;
