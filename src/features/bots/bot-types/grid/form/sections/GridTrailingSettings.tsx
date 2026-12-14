/**
 * Grid trailing up / trailing down (main-app spec 430): the form rows.
 *
 * Beta (main-app spec 395, key `gridTrailing`), shown like Max on bots: a user
 * who has not joined sees the label with a Beta chip and a "Join the beta"
 * link in place of the switch; a tester trades it on paper only while the
 * beta is paper-only. Spot Long grids sized in quote, and linear futures grids
 * of any strategy (spec 433).
 */
import React, { useMemo } from 'react';
import { gridTrailingDownMaxExtra } from '@gainium/backtester/dist/helper/gridTrailing';

import { BetaChip, BetaJoinLink } from '@/components/beta/BetaJoinLink';
import { NumberInput } from '@/components/ui/number-input';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import SettingsRow from '@/components/widgets/shared/SettingsRow';
import { unitAdornment } from '@/features/bots/shared/utils/unit-adornment';
import { useGridForm } from '@/hooks/bots/grid/useGridForm';
import { useBetaFeature, useBetaFeatureGate } from '@/hooks/useBetaProgram';
import { usePaperContext } from '@/hooks/usePaperContext';
import { GRID_TRAILING_BACKEND } from '@/lib/api/GraphQLQueries-fragments';
import type { BotFormAlert } from '@/types/bots/form';

export const GRID_TRAILING_BETA_KEY = 'gridTrailing';

const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

const fmt = (v: number) =>
  v >= 1
    ? v.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : `${+v.toPrecision(4)}`;

const alertsOf = (message: string | undefined, navId: string): BotFormAlert[] =>
  message ? [{ variant: 'error', message, navId }] : [];

const UP_TOOLTIP =
  'When the price is a full grid step above the top, the grid moves up one step: the lowest buy is cancelled and a buy is placed at the old top. Same levels, same budget. Optional limit: the highest price the top may reach.';
const DOWN_TOOLTIP =
  'When the price falls below the low, one buy level is added below the grid with extra funds from your balance, down to the limit you set. The extra funds are added to the bot budget, not counted as profit.';
const FUTURES_UP_TOOLTIP =
  'When the price is a full grid step above the top, the grid moves up one step. Same levels, same budget, same position size. The limit is the highest price the top may reach. With only trailing up on, a price stop loss moves up with the grid.';
const FUTURES_DOWN_TOOLTIP =
  'When the price is a full grid step below the low, the grid moves down one step. Same levels, same budget, same position size: no extra funds. The limit is the lowest price the low may reach. With only trailing down on, a short grid\'s price stop loss moves down with the grid.';
const PAPER_ONLY = 'Paper trading only during the beta';

export const GridTrailingSettings: React.FC = () => {
  const {
    formState: { formData, updateFormData, errors },
    quoteAsset,
  } = useGridForm();
  const gate = useBetaFeatureGate(GRID_TRAILING_BETA_KEY);
  const { feature } = useBetaFeature(GRID_TRAILING_BETA_KEY);
  const { isLiveTrading } = usePaperContext();
  const g = formData.grid ?? {};

  const futures = !!g.futures;
  // Linear futures grids are always sized in base; spot needs Long + quote.
  const eligible = futures
    ? !g.coinm
    : (g.strategy ?? 'LONG') === 'LONG' && (g.orderFixedIn ?? 'quote') === 'quote';
  const alreadyOn = !!(g.trailingUp || g.trailingDown);

  const extra = useMemo(() => {
    const levels = num(g.levels);
    const budget = num(g.budget);
    if (futures || !g.trailingDown || !(levels > 0) || !(budget > 0)) return null;
    // Each level holds about budget / levels of quote.
    const r = gridTrailingDownMaxExtra(
      {
        lowPrice: num(g.lowPrice),
        topPrice: num(g.topPrice),
        levels,
        budget,
        gridType: g.gridType ?? 'geometric',
        trailingDown: true,
        trailingDownLimit: num(g.trailingDownLimit),
      },
      budget / levels
    );
    return r.levels > 0 ? r : null;
  }, [futures, g.trailingDown, g.trailingDownLimit, g.levels, g.budget, g.lowPrice, g.topPrice, g.gridType]);

  if (!GRID_TRAILING_BACKEND || gate === null) return null;
  if (gate === 'denied' && !alreadyOn) return null;
  if (!eligible && !alreadyOn) return null;

  const liveBlocked =
    isLiveTrading && feature?.status === 'beta' && feature.paperOnly && !feature.liveAllowed;
  // Turning on needs access; turning off is always allowed.
  const switchFor = (key: 'trailingUp' | 'trailingDown', id: string) => {
    const checked = !!g[key];
    if (gate === 'join' && !checked)
      return <BetaJoinLink featureKey={GRID_TRAILING_BETA_KEY} label="Join the beta" />;
    const disabled = !checked && (liveBlocked || !eligible);
    const sw = (
      <span className="inline-flex items-center gap-xs">
        {feature?.status === 'beta' && <BetaChip />}
        <Switch
          id={id}
          checked={checked}
          disabled={disabled}
          onCheckedChange={(on) => updateFormData(key, on)}
        />
      </span>
    );
    return disabled && liveBlocked ? <Tooltip tooltip={PAPER_ONLY}>{sw}</Tooltip> : sw;
  };

  return (
    <>
      <SettingsRow
        name="Trailing up"
        tooltip={futures ? FUTURES_UP_TOOLTIP : UP_TOOLTIP}
        tooltipURL="/help/grid-trailing-up-down"
        navId="trailingUp"
        alerts={alertsOf(errors['trailingUpLimit'], 'trailingUpLimit')}
        trailing={switchFor('trailingUp', 'grid-trailing-up')}
      >
        {g.trailingUp ? (
          <NumberInput
            id="grid-trailing-up-limit"
            value={g.trailingUpLimit ?? ''}
            onChange={(v) => {
              const n = num(v);
              updateFormData('trailingUpLimit', n > 0 ? n : null);
            }}
            placeholder={futures ? 'Highest top price' : 'Highest top price (optional)'}
            showControls={false}
            endAdornment={quoteAsset ? unitAdornment(quoteAsset, { size: 'sm' }) : undefined}
          />
        ) : null}
      </SettingsRow>

      <SettingsRow
        name="Trailing down"
        tooltip={futures ? FUTURES_DOWN_TOOLTIP : DOWN_TOOLTIP}
        tooltipURL="/help/grid-trailing-up-down"
        navId="trailingDown"
        alerts={alertsOf(errors['trailingDownLimit'], 'trailingDownLimit')}
        trailing={switchFor('trailingDown', 'grid-trailing-down')}
      >
        {g.trailingDown ? (
          <div className="space-y-xs">
            <NumberInput
              id="grid-trailing-down-limit"
              value={g.trailingDownLimit ?? ''}
              onChange={(v) => {
                const n = num(v);
                updateFormData('trailingDownLimit', n > 0 ? n : null);
              }}
              placeholder={futures ? 'Lowest low price' : 'Lowest price to extend to'}
              showControls={false}
              endAdornment={quoteAsset ? unitAdornment(quoteAsset, { size: 'sm' }) : undefined}
            />
            {extra && (
              <Tooltip
                tooltip={`Up to ${extra.levels} extra buy levels, each about the size of a grid level. Keep this much free ${quoteAsset ?? 'quote'} or trailing down pauses until it is there.`}
              >
                <p className="text-xs text-muted-foreground" data-testid="grid-trailing-extra">
                  Extra funds: up to {fmt(extra.quote)} {quoteAsset}
                </p>
              </Tooltip>
            )}
          </div>
        ) : null}
      </SettingsRow>
    </>
  );
};
