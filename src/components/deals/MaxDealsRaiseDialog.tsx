// "Max active deals reached": raise the blocking limit(s) in place and open the
// deal (spec 179). Decisions live in ./maxDealsRaise; this file renders them.
import { AlertTriangle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NumberInput } from '@/components/ui/number-input';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { IS_CLOUD } from '@/config/mode';
import { useAuthStore } from '@/stores/authStore';
import { useExchangesStore } from '@/stores/exchangesStore';
import {
  BotTypesEnum,
  StartConditionEnum,
  type DCABot,
} from '@/types';
import { formatNumber } from '@/utils/numberFormatter';

import {
  asapExtraDeals,
  RAISE_STEPS,
  parseDealLimit,
  quickRaiseValues,
  raiseCreditsImpact,
  raiseValuesValid,
  resolveRaise,
  type BlockingLimit,
  type OpenDealCounts,
  type RaiseTarget,
} from './maxDealsRaise';

export type RaiseBot = Pick<DCABot, 'settings' | 'symbol'> &
  Partial<Pick<DCABot, 'status' | 'exchangeUUID'>>;

export interface MaxDealsRaiseRequest {
  limits: BlockingLimit[];
  counts: OpenDealCounts;
  /** The pair the deal opens on (multi-pair), or the bot's only pair. */
  symbol: string | undefined;
}

interface MaxDealsRaiseDialogProps {
  request: MaxDealsRaiseRequest | null;
  bot: RaiseBot | undefined;
  isComboBot: boolean;
  pairs: string[];
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (target: RaiseTarget) => void;
}

type Values = { bot?: number; pair?: number };

const toNumber = (v: number | string): number | undefined => {
  if (v === '' || v === undefined) return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export function MaxDealsRaiseDialog({
  request,
  bot,
  isComboBot,
  pairs,
  pending,
  error,
  onCancel,
  onConfirm,
}: MaxDealsRaiseDialogProps) {
  const [values, setValues] = useState<Values>({});
  useEffect(() => {
    if (!request) return;
    const next: Values = {};
    for (const l of request.limits) next[l.kind] = l.min;
    setValues(next);
  }, [request]);

  const settings = bot?.settings;
  const limits = request?.limits ?? [];
  const valid = raiseValuesValid(limits, values);
  const target = useMemo(
    () => resolveRaise({ maxNumberOfOpenDeals: settings?.maxNumberOfOpenDeals }, values),
    [settings?.maxNumberOfOpenDeals, values]
  );

  const affiliate = useExchangesStore(
    (s) => !!s.exchanges[bot?.exchangeUUID ?? '']?.affiliate
  );
  const user = useAuthStore((s) => s.user);
  const availableCredits =
    Number(user?.subscription?.credits?.balance ?? 0) -
    Number(user?.subscription?.credits?.locked ?? 0);

  const credits = useMemo(() => {
    if (!IS_CLOUD || !settings || !valid) return null;
    return raiseCreditsImpact({
      botType: isComboBot ? BotTypesEnum.combo : BotTypesEnum.dca,
      type: settings.type,
      pairs: pairs.length,
      indicators: settings.indicators,
      dcaCondition: settings.dcaCondition,
      affiliate,
      oldDeals: settings.maxNumberOfOpenDeals,
      newDeals: target.maxNumberOfOpenDeals ?? settings.maxNumberOfOpenDeals,
    });
  }, [settings, valid, isComboBot, pairs.length, affiliate, target]);
  const shortfall =
    credits && user && credits.delta > availableCredits
      ? credits.delta - availableCredits
      : 0;

  const asapExtra = useMemo(() => {
    if (
      !request ||
      !settings ||
      !valid ||
      settings.startCondition !== StartConditionEnum.asap ||
      bot?.status !== 'open'
    ) {
      return null;
    }
    return asapExtraDeals({
      botLimit: parseDealLimit(
        target.maxNumberOfOpenDeals ?? settings.maxNumberOfOpenDeals
      ),
      pairLimit: parseDealLimit(target.maxDealsPerPair ?? settings.maxDealsPerPair),
      counts: request.counts,
      pairs,
      symbol: request.symbol,
      useMulti: settings.useMulti === true,
    });
  }, [request, settings, valid, bot?.status, target, pairs]);

  const raisedTo = target.maxNumberOfOpenDeals ?? target.maxDealsPerPair;

  const renderRow = (l: BlockingLimit) => {
    const value = values[l.kind];
    const label = l.kind === 'bot' ? 'Max active deals' : 'Max deals per pair';
    const status =
      l.kind === 'bot'
        ? `This bot has ${l.count} of ${l.saved} active deals.`
        : `${l.symbol}: ${l.count} of ${l.saved} deals`;
    return (
      <div key={l.kind} className="space-y-2" data-testid={`raise-row-${l.kind}`}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`raise-${l.kind}`} className="text-sm font-medium">
            {label}
          </label>
          <span className="text-xs text-muted-foreground">{status}</span>
        </div>
        <div className="flex items-center gap-2">
          <NumberInput
            id={`raise-${l.kind}`}
            value={value ?? ''}
            min={l.min}
            step={1}
            showControls={false}
            className="w-24"
            onChange={(v) => setValues((prev) => ({ ...prev, [l.kind]: toNumber(v) }))}
          />
          {quickRaiseValues(l.saved).map((q, i) => (
            <Button
              key={q}
              type="button"
              size="sm"
              variant={value === q ? 'default' : 'outline'}
              disabled={q < l.min}
              onClick={() => setValues((prev) => ({ ...prev, [l.kind]: q }))}
            >
              +{RAISE_STEPS[i]}
            </Button>
          ))}
        </div>
        {value !== undefined && value < l.min && (
          <p className="text-xs text-destructive">Minimum {l.min}</p>
        )}
      </div>
    );
  };

  return (
    <Dialog open={!!request} onOpenChange={(open) => !open && !pending && onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Max active deals reached</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {limits.map(renderRow)}

          {target.botRaisedForPair && target.maxNumberOfOpenDeals && (
            <p className="text-xs text-muted-foreground" data-testid="raise-bot-with-pair">
              Max active deals: {settings?.maxNumberOfOpenDeals} → {target.maxNumberOfOpenDeals}
            </p>
          )}

          {credits && (
            <div className="flex items-center justify-between text-sm" data-testid="raise-credits">
              <span className="text-muted-foreground">Credits locked</span>
              {credits.delta > 0 ? (
                <span className="font-medium">
                  {formatNumber(credits.before, true)} → {formatNumber(credits.after, true)}{' '}
                  <span className="text-warning">(+{formatNumber(credits.delta, true)})</span>
                </span>
              ) : (
                <span className="font-medium">No extra credits</span>
              )}
            </div>
          )}

          {shortfall > 0 && (
            <p className="text-xs text-destructive" data-testid="raise-shortfall">
              Not enough credits: {formatNumber(shortfall, true)} short.{' '}
              <RouterLink to="/subscription" className="font-medium underline">
                Subscription
              </RouterLink>
            </p>
          )}

          {asapExtra !== null && asapExtra > 0 && (
            <div
              className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs"
              data-testid="raise-asap"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span className="flex-1">
                This bot starts deals ASAP. Raising Max active deals to{' '}
                {target.maxNumberOfOpenDeals ?? settings?.maxNumberOfOpenDeals} lets it
                open up to {asapExtra} more deal{asapExtra === 1 ? '' : 's'} on its own.
              </span>
              <Tooltip tooltip="With a free slot an ASAP bot opens a deal by itself, and it may take the new slot before your manual deal does.">
                <InfoIcon />
              </Tooltip>
            </div>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button
            onClick={() => onConfirm(target)}
            disabled={!valid || pending || shortfall > 0}
            data-testid="raise-confirm"
          >
            {pending
              ? 'Saving...'
              : `Raise to ${raisedTo ?? ''} and open deal`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
