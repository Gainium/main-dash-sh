// Split deal (main-app spec 447): one open terminal deal becomes 2 to 10
// terminal deals with their own quantity and average price. The numbers live
// in `splitDealPlan.ts`; this file only draws them.
import { Check, Lock, LockOpen, Split, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDialogPresentation } from '@/components/ui/dialog-presentation';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Slider } from '@/components/ui/slider';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { IS_CLOUD } from '@/config/mode';
import {
  useMarketPrice,
  usePairLimits,
} from '@/features/bots/shared/runtime/dialogs/AdjustFundsDialog';
import type { DealRef } from '@/features/deals/actions/dealRef';
import { useSplitDeal } from '@/hooks/useDealActions';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useExchangesStore } from '@/stores/exchangesStore';
import { terminalCost } from '@/utils/bots/credits';
import { formatNumber } from '@/utils/numberFormatter';
import {
  SPLIT_MAX_DEALS,
  SPLIT_MIN_DEALS,
  applySplitEdit,
  equalSplit,
  splitRowProblems,
  splitTotals,
  togglePin,
  toSplitPieces,
  tpReachedRows,
  type SplitContext,
  type SplitField,
  type SplitPiece,
} from './splitDealPlan';

interface SplitDealDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal: DealRef | null;
}

const PIN_TOOLTIP =
  'Rows you edit are pinned. The rows that are not pinned share the rest, so the deals together always keep the quantity and the cost of this deal. Click the lock to pin or release a row.';
const EXITS_TOOLTIP =
  'Copy gives every new deal this deal’s take profit and stop loss, measured from the new deal’s own average price. DCA always starts off: turn it on per deal afterwards.';

const trimNumber = (value: number, decimals: number): string =>
  Number.isFinite(value) ? String(Number(value.toFixed(decimals))) : '';

const decimalsOf = (step: number): number =>
  step > 0 ? Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)) : 8;

/** A cell edited as text and applied on blur or Enter, so typing is never fought. */
function SplitCell({
  value,
  onCommit,
  label,
  className,
}: {
  value: string;
  onCommit: (value: number) => void;
  label: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);
  const commit = () => {
    setEditing(false);
    if (draft.trim() === value) return;
    onCommit(Number(draft.replace(',', '.')));
  };
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      value={draft}
      onFocus={() => setEditing(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setDraft(value);
          setEditing(false);
        }
      }}
      className={cn('h-8 px-2 text-right text-sm tabular-nums', className)}
    />
  );
}

// The body reads pair limits and prices, so it mounts only while open: hosts
// mount this dialog for every deal list, most never open it.
export function SplitDealDialog(props: SplitDealDialogProps) {
  return props.open && props.deal ? <SplitDealDialogBody {...props} /> : null;
}

function SplitDealDialogBody({
  open,
  onOpenChange,
  deal,
}: SplitDealDialogProps) {
  const trade = deal?.trade;
  const baseAsset = deal?.baseAsset ?? '';
  const quoteAsset = deal?.quoteAsset ?? '';
  // The base the deal holds. Lists differ in what they load: the first
  // positive figure wins (a spot long's usage base is 0).
  const totalQty =
    [
      deal?.percentBasis?.remainingBase,
      trade?.size,
      trade?.currentBalance?.base,
      trade?.usage?.current?.base,
    ]
      .map((v) => Math.abs(Number(v) || 0))
      .find((v) => v > 0) ?? 0;
  const avgPrice = deal?.percentBasis?.avgPrice || trade?.avgPrice || 0;
  const limits = usePairLimits(
    deal?.symbol,
    deal?.exchange,
    baseAsset,
    quoteAsset,
  );
  const marketPrice = useMarketPrice(deal?.symbol, deal?.exchange) ?? 0;

  const ctx = useMemo<SplitContext>(
    () => ({
      totalQty,
      avgPrice,
      step: limits?.step ?? 0,
      minQty: limits?.minBase ?? 0,
    }),
    [totalQty, avgPrice, limits?.step, limits?.minBase],
  );
  const qtyDecimals = decimalsOf(ctx.step);
  // Enough decimals for the price's size: 2 at 1,000+, more for small prices.
  const priceDecimals =
    avgPrice >= 1000
      ? 2
      : avgPrice >= 1
        ? 4
        : Math.min(10, 2 - Math.floor(Math.log10(avgPrice || 1)) + 4);

  const [pieces, setPieces] = useState<SplitPiece[]>(() => equalSplit(2, ctx));
  const [editError, setEditError] = useState<string | null>(null);
  const [copyExits, setCopyExits] = useState<'copy' | 'none'>('copy');

  // A fresh, equal split each time the dialog opens or the deal changes.
  useEffect(() => {
    if (open) {
      setPieces(equalSplit(2, ctx));
      setEditError(null);
      setCopyExits('copy');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, deal?.id, ctx.totalQty, ctx.step]);

  const edit = (index: number, field: SplitField, value: number) => {
    const result = applySplitEdit(pieces, index, field, value, ctx);
    setEditError(result.error);
    setPieces(result.pieces);
  };

  const totals = splitTotals(pieces, ctx);
  const problems = splitRowProblems(
    pieces,
    {
      minQty: limits?.minBase ?? 0,
      minNotional: limits?.minQuote ?? 0,
      price: marketPrice,
    },
    baseAsset,
    quoteAsset,
  );

  const exits = trade?.exitSettings;
  const copiedTp =
    copyExits === 'copy' &&
    exits?.useTp &&
    !exits.useMultiTp &&
    !exits.useFixedTPPrices
      ? Number(exits.tpPerc) || null
      : null;
  const tpReached = tpReachedRows(pieces, copiedTp, !!deal?.long, marketPrice);

  const affiliate = useExchangesStore(
    (s) => !!s.exchanges[deal?.exchangeUUID ?? '']?.affiliate,
  );
  const user = useAuthStore((s) => s.user);
  const newModel = !!user?.subscription?.newSubscription;
  const newDeals = pieces.length - 1;
  const creditsNeeded =
    IS_CLOUD && newModel && !affiliate ? terminalCost * newDeals : 0;
  const availableCredits =
    Number(user?.subscription?.credits?.balance ?? 0) -
    Number(user?.subscription?.credits?.locked ?? 0);
  const shortfall = Math.max(0, creditsNeeded - Math.max(0, availableCredits));

  const split = useSplitDeal();
  // The deal panel draws dialogs inline in a narrow column: one block per deal.
  const compact = useDialogPresentation() === 'inline';

  const blockedReason = !(totalQty > 0 && avgPrice > 0)
    ? 'This deal has no position to split'
    : !totals.whole
      ? 'The deals must add up to the whole position'
      : problems.find(Boolean)
        ? 'Each deal must meet the pair’s minimums'
        : shortfall > 0
          ? 'Not enough credits'
          : null;

  const submit = () => {
    if (!deal?.botId || blockedReason) return;
    split.mutate(
      {
        botId: deal.botId,
        dealId: deal.dealId,
        pieces: toSplitPieces(pieces),
        copyExits: copyExits === 'copy',
      },
      {
        onSuccess: () => {
          toast.success(`Deal split into ${pieces.length} deals`);
          onOpenChange(false);
        },
        onError: (error) => {
          toast.error(error.message || 'Failed to split deal');
        },
      },
    );
  };

  const isLong = !!deal?.long;
  const pnlOf = (piece: SplitPiece) =>
    marketPrice > 0
      ? // Rounded to cents: a small piece's P&L would otherwise show 8 decimals.
        Math.round(
          piece.qty * (marketPrice - piece.avgPrice) * (isLong ? 1 : -1) * 100,
        ) / 100
      : null;

  const pinButton = (piece: SplitPiece, i: number) => (
    <button
      type="button"
      aria-label={piece.pin ? `Release deal ${i + 1}` : `Pin deal ${i + 1}`}
      className={cn(
        'inline-flex h-6 w-6 items-center justify-center rounded',
        piece.pin ? 'text-primary' : 'text-muted-foreground',
      )}
      onClick={() => setPieces(togglePin(pieces, i))}
    >
      {piece.pin ? (
        <Lock className="h-4 w-4" />
      ) : (
        <LockOpen className="h-4 w-4" />
      )}
    </button>
  );
  const totalsMark = totals.whole ? (
    <Check className="ml-auto h-4 w-4 text-success" aria-label="Totals match" />
  ) : (
    <X
      className="ml-auto h-4 w-4 text-destructive"
      aria-label="Totals differ"
    />
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-2xl max-w-[95vw]"
        data-testid="split-deal-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-xs text-base sm:text-lg">
            <Split className="h-5 w-5" aria-hidden />
            Split deal
          </DialogTitle>
          <DialogDescription>
            {deal?.symbol} · {formatNumber(totalQty, true)} {baseAsset} at{' '}
            {formatNumber(avgPrice, true)}
            {marketPrice > 0 && (
              <> · market {formatNumber(marketPrice, true)}</>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <Label className="text-sm text-muted-foreground">
              Number of deals
            </Label>
            <Slider
              className="min-w-[120px] flex-1"
              min={SPLIT_MIN_DEALS}
              max={SPLIT_MAX_DEALS}
              step={1}
              value={pieces.length}
              onChange={(n) => {
                if (n !== pieces.length) {
                  setPieces(equalSplit(n, ctx));
                  setEditError(null);
                }
              }}
              aria-label="Number of deals"
            />
            <span
              className="w-6 text-right font-medium tabular-nums"
              data-testid="split-count"
            >
              {pieces.length}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPieces(equalSplit(pieces.length, ctx));
                setEditError(null);
              }}
            >
              Reset to equal
            </Button>
          </div>

          {compact ? (
            <div className="space-y-2" data-testid="split-table">
              {pieces.map((piece, i) => {
                const pnl = pnlOf(piece);
                const problem = problems[i];
                return (
                  <div
                    key={i}
                    className={cn(
                      'rounded-md border border-border p-2',
                      problem && 'bg-destructive/10',
                    )}
                    data-testid={`split-row-${i}`}
                  >
                    <div className="mb-1 flex items-center justify-between text-sm">
                      {problem ? (
                        <Tooltip tooltip={problem}>
                          <span className="font-medium text-destructive">
                            #{i + 1}
                          </span>
                        </Tooltip>
                      ) : (
                        <span className="font-medium">#{i + 1}</span>
                      )}
                      <div className="flex items-center gap-2 text-xs tabular-nums">
                        <span className="text-muted-foreground">
                          {formatNumber(piece.qty * piece.avgPrice, true)}{' '}
                          {quoteAsset}
                        </span>
                        {pnl !== null && (
                          <span
                            className={
                              pnl >= 0 ? 'text-success' : 'text-destructive'
                            }
                          >
                            {formatNumber(pnl, true)}
                          </span>
                        )}
                        {pinButton(piece, i)}
                      </div>
                    </div>
                    <div className="grid grid-cols-[1.3fr_0.9fr_1.3fr] gap-1">
                      {(
                        [
                          [
                            'qty',
                            `Qty (${baseAsset})`,
                            trimNumber(piece.qty, qtyDecimals),
                          ],
                          [
                            'pct',
                            '%',
                            trimNumber((piece.qty / (totalQty || 1)) * 100, 2),
                          ],
                          [
                            'avgPrice',
                            'Avg price',
                            trimNumber(piece.avgPrice, priceDecimals),
                          ],
                        ] as const
                      ).map(([field, title, value]) => (
                        <div key={field} className="min-w-0">
                          <div className="text-xs text-muted-foreground">
                            {title}
                          </div>
                          <SplitCell
                            label={`Deal ${i + 1} ${field === 'qty' ? 'quantity' : field === 'pct' ? 'percent' : 'average price'}`}
                            value={value}
                            onCommit={(v) => edit(i, field, v)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div
                className="flex items-center justify-between text-sm font-medium tabular-nums"
                data-testid="split-totals"
              >
                <span>Total</span>
                <span className="flex items-center gap-2">
                  {formatNumber(totals.qty, true)} {baseAsset} ·{' '}
                  {formatNumber(
                    totals.qty > 0 ? totals.cost / totals.qty : 0,
                    true,
                  )}{' '}
                  · {formatNumber(totals.cost, true)} {quoteAsset}
                  {totalsMark}
                </span>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table
                className="w-full table-fixed text-sm"
                data-testid="split-table"
              >
                <colgroup>
                  <col className="w-[76px]" />
                  <col />
                  <col className="w-[76px]" />
                  <col />
                  <col />
                  <col />
                  <col className="w-[32px]" />
                </colgroup>
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="py-1 text-left font-normal">Deal</th>
                    <th className="py-1 text-right font-normal">
                      Qty ({baseAsset})
                    </th>
                    <th className="py-1 text-right font-normal">%</th>
                    <th className="py-1 text-right font-normal">Avg price</th>
                    <th className="py-1 text-right font-normal">
                      Cost ({quoteAsset})
                    </th>
                    <th className="py-1 text-right font-normal">P&amp;L</th>
                    <th className="py-1 text-right font-normal">
                      <Tooltip tooltip={PIN_TOOLTIP}>
                        <InfoIcon />
                      </Tooltip>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pieces.map((piece, i) => {
                    const pnl = pnlOf(piece);
                    const problem = problems[i];
                    return (
                      <tr
                        key={i}
                        className={cn(
                          'border-t border-border',
                          problem && 'bg-destructive/10',
                        )}
                        data-testid={`split-row-${i}`}
                      >
                        <td className="py-1 pr-1">
                          {problem ? (
                            <Tooltip tooltip={problem}>
                              <span className="text-destructive">#{i + 1}</span>
                            </Tooltip>
                          ) : (
                            `#${i + 1}`
                          )}
                        </td>
                        <td className="py-1 pl-1">
                          <SplitCell
                            label={`Deal ${i + 1} quantity`}
                            value={trimNumber(piece.qty, qtyDecimals)}
                            onCommit={(v) => edit(i, 'qty', v)}
                          />
                        </td>
                        <td className="py-1 pl-1">
                          <SplitCell
                            label={`Deal ${i + 1} percent`}
                            value={trimNumber(
                              (piece.qty / (totalQty || 1)) * 100,
                              2,
                            )}
                            onCommit={(v) => edit(i, 'pct', v)}
                          />
                        </td>
                        <td className="py-1 pl-1">
                          <SplitCell
                            label={`Deal ${i + 1} average price`}
                            value={trimNumber(piece.avgPrice, priceDecimals)}
                            onCommit={(v) => edit(i, 'avgPrice', v)}
                          />
                        </td>
                        <td className="py-1 text-right tabular-nums">
                          {formatNumber(piece.qty * piece.avgPrice, true)}
                        </td>
                        <td
                          className={cn(
                            'py-1 text-right tabular-nums',
                            pnl !== null &&
                              (pnl >= 0 ? 'text-success' : 'text-destructive'),
                          )}
                        >
                          {pnl !== null ? formatNumber(pnl, true) : ''}
                        </td>
                        <td className="py-1 text-right">
                          {pinButton(piece, i)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr
                    className="border-t border-border font-medium"
                    data-testid="split-totals"
                  >
                    <td className="py-1">Total</td>
                    <td className="py-1 text-right tabular-nums">
                      {formatNumber(totals.qty, true)}
                    </td>
                    <td className="py-1 text-right tabular-nums">100</td>
                    <td className="py-1 text-right tabular-nums">
                      {formatNumber(
                        totals.qty > 0 ? totals.cost / totals.qty : 0,
                        true,
                      )}
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {formatNumber(totals.cost, true)}
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {marketPrice > 0
                        ? formatNumber(
                            pieces.reduce((s, p) => s + (pnlOf(p) ?? 0), 0),
                            true,
                          )
                        : ''}
                    </td>
                    <td className="py-1 text-right">{totalsMark}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {editError && (
            <p
              className="text-xs text-destructive"
              data-testid="split-edit-error"
            >
              {editError}
            </p>
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center gap-1 text-sm font-medium">
              TP and SL on the new deals
              <Tooltip tooltip={EXITS_TOOLTIP}>
                <InfoIcon />
              </Tooltip>
            </div>
            <RadioGroup
              value={copyExits}
              onValueChange={(v) =>
                setCopyExits(v === 'none' ? 'none' : 'copy')
              }
              className="gap-1"
            >
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="copy" aria-label="Copy from this deal" />
                Copy from this deal
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="none" aria-label="Start with none" />
                Start with none
              </label>
            </RadioGroup>
            {tpReached.length > 0 && (
              <p
                className="text-xs text-warning"
                data-testid="split-tp-reached"
              >
                Deal {tpReached.map((i) => `#${i + 1}`).join(', ')}: take profit
                already reached, closes at once
              </p>
            )}
          </div>

          {creditsNeeded > 0 && (
            <div
              className="space-y-1 border-t border-border pt-3 text-sm"
              data-testid="split-credits"
            >
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Credits locked</span>
                <span className="font-medium">
                  +{formatNumber(creditsNeeded, true)}
                </span>
              </div>
              {shortfall > 0 && (
                <p
                  className="text-xs text-destructive"
                  data-testid="split-shortfall"
                >
                  Not enough credits: {formatNumber(shortfall, true)} short.{' '}
                  <RouterLink
                    to="/subscription"
                    className="font-medium underline"
                  >
                    Subscription
                  </RouterLink>
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex-col gap-sm sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Tooltip tooltip={blockedReason ?? ''}>
            <span>
              <Button
                onClick={submit}
                disabled={!!blockedReason || split.isPending}
                data-testid="split-confirm"
              >
                {split.isPending
                  ? 'Splitting…'
                  : `Split into ${pieces.length} deals`}
              </Button>
            </span>
          </Tooltip>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
