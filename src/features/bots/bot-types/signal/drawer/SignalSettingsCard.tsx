/**
 * Read-only view of a Signal Bot's own settings (the "Signal" sub-tab of the
 * drawer's Settings tab, in the place of the hedge bot's shared settings):
 * the pair filters, the pairs its signals added, the signal behaviour
 * switches and the max signal age. The rest — size,
 * entry type, TP/SL, leverage — is each side's settings (Long / Short tabs).
 */
import React from 'react';

import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import CoinPair from '@/components/widgets/shared/CoinPair';
import type { SignalBot, SignalListBot } from '@/types/signalBot';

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

const Pairs: React.FC<{ symbols: string[]; exchange?: string | undefined }> = ({
  symbols,
  exchange,
}) => (
  <CoinPair
    symbols={symbols}
    maxDisplay={4}
    iconSize="sm"
    layout="horizontal"
    {...(exchange ? { exchange } : {})}
  />
);

/** The pairs a Signal Bot holds, as BASE/QUOTE when the assets are known. */
const signalHeldPairs = (
  symbol: SignalBot['symbol'] | null | undefined
): string[] =>
  (symbol ?? [])
    .map((s) => {
      const v = s.value;
      if (v?.baseAsset && v.quoteAsset) return `${v.baseAsset}/${v.quoteAsset}`;
      return v?.symbol ?? s.key ?? '';
    })
    .filter(Boolean);

export const SignalSettingsCard: React.FC<{
  settings: SignalListBot['signalSettings'];
  /** The bot's container `symbol` list: the pairs its signals added. */
  symbol?: SignalBot['symbol'] | null;
  exchange?: string | undefined;
}> = ({ settings, symbol, exchange }) => {
  const s = settings ?? {};
  const maxAge = Number(s.maxSignalAgeSec ?? 0);
  const quotes = s.quoteFilter ?? [];
  const allow = s.allowPairs ?? [];
  const block = s.blockPairs ?? [];
  const held = signalHeldPairs(symbol);
  return (
    <div className="space-y-2" data-testid="signal-settings-card">
      <Row
        label="Quote currency"
        tooltip={SIGNAL_TOOLTIPS.quoteFilter}
        value={quotes.length ? quotes.join(', ') : 'Any'}
      />
      <Row
        label="Allow list"
        tooltip={SIGNAL_TOOLTIPS.allowPairs}
        value={
          allow.length ? <Pairs symbols={allow} exchange={exchange} /> : 'Any'
        }
      />
      {block.length ? (
        <Row
          label="Block list"
          tooltip={SIGNAL_TOOLTIPS.blockPairs}
          value={<Pairs symbols={block} exchange={exchange} />}
        />
      ) : null}
      {held.length ? (
        <Row
          label="Pairs (added by signals)"
          tooltip={SIGNAL_TOOLTIPS.currentPairs}
          value={<Pairs symbols={held} exchange={exchange} />}
        />
      ) : null}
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
