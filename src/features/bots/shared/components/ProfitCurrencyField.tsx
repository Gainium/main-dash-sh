import { NumberInput } from "@/components/ui/number-input";
import SettingsAlert from "@/components/ui/SettingsAlert";
import { Slider } from "@/components/ui/slider";
import { TerminalButtonStack } from "@/components/ui/terminal-button-stack";
import type { BotFormUpdateValue } from "@/contexts/bots/form/BotFormProvider";
import { unitAdornment } from "@/features/bots/shared/utils/unit-adornment";
import { useLatestPrices } from "@/hooks/useLatestPrices";
import { CloseConditionEnum, StrategyEnum } from "@/types";
import type { BotFormData } from "@/types/bots/form";
import {
  parseProfitSplit,
  plainAmount,
  previewProfitSplit,
  PROFIT_SPLIT_BACKEND,
  PROFIT_SPLIT_DEFAULT,
  PROFIT_SPLIT_MAX,
  PROFIT_SPLIT_MIN,
  PROFIT_SPLIT_MULTI_TP_ERROR,
  splitProfitCurrency,
  suggestedSize,
  type ProfitSplitPreview,
} from "@/utils/bots/dca/profit-split";
import React, { useEffect, useMemo } from "react";

/** Points the rounded split may be off before it is worth a warning. */
const ROUNDING_ONE_PAIR = 5;
const ROUNDING_MANY_PAIRS = 15;
const DEFAULT_FEE = 0.001;

// eslint-disable-next-line react-refresh/only-export-components
export const profitCurrencyTooltip = (allowBoth: boolean): string =>
  `Choose quote currency if you expect the pair to move sideways or down and you want to make profit in quote currency. Choose the base currency if you expect the pair to move sideways or up and you want to make profit in base currency.${
    allowBoth && PROFIT_SPLIT_BACKEND
      ? " Choose Both to keep part of each profit in base and take the rest in quote, with one closing order."
      : ""
  }`;

type Update = (
  field: "profitCurrency" | "profitSplitBase",
  value: BotFormUpdateValue,
) => void;

export interface ProfitCurrencyFieldProps {
  formData: BotFormData;
  updateFormData: Update;
  baseAsset: string;
  quoteAsset: string;
  /** Show "Both". Spot DCA only; the caller knows what it renders. */
  allowBoth: boolean;
  disabled?: boolean;
  /** An open deal: its own size and entry price instead of the order size. */
  position?: { qty: number; price: number; step: number } | undefined;
  /** False when several deals are edited at once: no single size to show. */
  showAmounts?: boolean;
}

/**
 * Profit currency of a bot or a deal: base, quote, or both with one closing
 * order (the share kept in base is `profitSplitBase`).
 */
export const ProfitCurrencyField: React.FC<ProfitCurrencyFieldProps> = ({
  formData,
  updateFormData,
  baseAsset,
  quoteAsset,
  allowBoth,
  disabled = false,
  position,
  showAmounts = true,
}) => {
  const slice = formData.type === "combo" ? formData.combo : formData.dca;
  const offered = allowBoth && PROFIT_SPLIT_BACKEND;
  const share = offered
    ? parseProfitSplit(formData.dca.profitSplitBase)
    : undefined;
  const own = splitProfitCurrency(slice.strategy);

  // Flipping the direction moves the currency the capital comes back in.
  const misaligned = share !== undefined && slice.profitCurrency !== own;
  useEffect(() => {
    if (misaligned && !disabled) updateFormData("profitCurrency", own);
  }, [misaligned, disabled, own, updateFormData]);

  return (
    <div className="space-y-sm">
      <TerminalButtonStack
        value={share !== undefined ? "both" : (slice.profitCurrency ?? "quote")}
        onValueChange={(value) => {
          if (value === "both") {
            updateFormData("profitCurrency", own);
            updateFormData("profitSplitBase", `${PROFIT_SPLIT_DEFAULT}`);
            return;
          }
          if (offered) updateFormData("profitSplitBase", "0");
          updateFormData("profitCurrency", value as "base" | "quote");
        }}
        options={[
          {
            value: "base",
            label: baseAsset,
            buttonClassName: "flex-1 min-w-0",
          },
          {
            value: "quote",
            label: quoteAsset,
            buttonClassName: "flex-1 min-w-0",
          },
          ...(offered
            ? [
                {
                  value: "both",
                  label: "Both",
                  buttonClassName: "flex-1 min-w-0",
                },
              ]
            : []),
        ]}
        className="w-full"
        disabled={disabled}
      />
      {share !== undefined && (
        <ProfitSplitPanel
          formData={formData}
          updateFormData={updateFormData}
          baseAsset={baseAsset}
          quoteAsset={quoteAsset}
          share={share}
          disabled={disabled}
          position={position}
          showAmounts={showAmounts}
        />
      )}
    </div>
  );
};

type Row = ProfitSplitPreview & { asset: string; step: number; price: number };

const ProfitSplitPanel: React.FC<
  Omit<ProfitCurrencyFieldProps, "allowBoth"> & { share: number }
> = ({
  formData,
  updateFormData,
  baseAsset,
  quoteAsset,
  share,
  disabled,
  position,
  showAmounts,
}) => {
  const { dca, pair, pairMetadata, pairPrecisionMap, userFee } = formData;
  const long = dca.strategy !== StrategyEnum.short;
  const inBase = dca.orderSizeType === "base";
  const pairs = useMemo(
    () => [...new Set([pair ?? []].flat().filter(Boolean))],
    [pair],
  );
  const prices = useLatestPrices(true);

  const rows = useMemo(() => {
    const sized = position || inBase || dca.orderSizeType === "quote";
    if (!sized || !showAmounts) return [];
    const fee = Math.max(
      Number(userFee?.makerCommission ?? DEFAULT_FEE) || 0,
      Number(userFee?.takerCommission ?? DEFAULT_FEE) || 0,
    );
    const result: Row[] = [];
    for (const p of pairs) {
      const meta = pairMetadata?.[p];
      const step = position?.step ?? pairPrecisionMap?.[p]?.baseStep ?? 0;
      const price =
        position?.price ??
        Number(
          prices.find(
            (row) =>
              row.symbol === meta?.pair && row.exchange === meta.exchange,
          )?.price ?? 0,
        );
      const preview = previewProfitSplit({
        long,
        share,
        size: position?.qty ?? (Number(dca.baseOrderSize) || 0),
        inBase: position ? true : inBase,
        price,
        tp: (Number(dca.tpPerc) || 0) / 100,
        fee,
        step,
      });
      if (preview) {
        result.push({
          ...preview,
          asset: meta?.baseAsset?.name ?? p,
          step,
          price,
        });
      }
    }
    return result;
  }, [
    dca.baseOrderSize,
    dca.orderSizeType,
    dca.tpPerc,
    inBase,
    long,
    pairMetadata,
    pairPrecisionMap,
    pairs,
    position,
    prices,
    share,
    showAmounts,
    userFee,
  ]);

  const setShare = (value: number) =>
    updateFormData(
      "profitSplitBase",
      `${Math.min(PROFIT_SPLIT_MAX, Math.max(PROFIT_SPLIT_MIN, value || PROFIT_SPLIT_MIN))}`,
    );

  return (
    <div className="space-y-sm" data-testid="profit-split-panel">
      <div className="flex items-center justify-between gap-sm">
        <span className="text-sm">
          Profit kept in {pairs.length > 1 ? "each coin" : baseAsset}
        </span>
        <NumberInput
          value={share}
          onChange={(value) => setShare(Number(value))}
          min={PROFIT_SPLIT_MIN}
          max={PROFIT_SPLIT_MAX}
          className="w-28"
          endAdornment={unitAdornment("%")}
          showControls={false}
          disabled={!!disabled}
          aria-label="Profit kept in base (%)"
        />
      </div>
      <Slider
        value={share}
        onChange={(value) => setShare(Number(value))}
        min={5}
        max={95}
        step={5}
        disabled={!!disabled}
      />
      <ProfitSplitNotice
        rows={rows}
        pairCount={pairs.length}
        share={share}
        baseAsset={baseAsset}
        quoteAsset={quoteAsset}
        long={long}
        inBase={inBase && !position}
        openDeal={!!position}
        multipleTargets={!!dca.useMultiTp && (dca.multiTp?.length ?? 0) > 1}
        knownClose={
          dca.useTp !== false &&
          dca.dealCloseCondition === CloseConditionEnum.tp
        }
      />
    </div>
  );
};

const ProfitSplitNotice: React.FC<{
  rows: Row[];
  pairCount: number;
  share: number;
  baseAsset: string;
  quoteAsset: string;
  long: boolean;
  inBase: boolean;
  openDeal: boolean;
  multipleTargets: boolean;
  knownClose: boolean;
}> = ({
  rows,
  pairCount,
  share,
  baseAsset,
  quoteAsset,
  long,
  inBase,
  openDeal,
  multipleTargets,
  knownClose,
}) => {
  if (multipleTargets) {
    return (
      <SettingsAlert variant="error" title={PROFIT_SPLIT_MULTI_TP_ERROR} />
    );
  }
  if (!knownClose) {
    return (
      <SettingsAlert
        variant="info"
        title="Amounts are set at the closing price"
      />
    );
  }
  const row = rows[0];
  if (!row) return null;

  const size = (of: Row, quote: number) =>
    inBase
      ? `${suggestedSize(quote / of.price)} ${of.asset}`
      : `${suggestedSize(quote)} ${quoteAsset}`;

  if (pairCount > 1) {
    const tooSmall = rows.filter((r) => r.base <= 0);
    if (tooSmall.length) {
      const largest = tooSmall.reduce((a, b) =>
        b.minSize > a.minSize ? b : a,
      );
      return (
        <SettingsAlert
          variant="warning"
          title={`Too small on ${tooSmall.map((r) => r.asset).join(", ")}. Use ${size(largest, largest.minSize)} or more`}
          description="On these pairs the profit of a deal that closes on its base order is less than one exchange step, so all of it stays in one currency."
        />
      );
    }
    const rounded = rows.filter(
      (r) => Math.abs(r.actualShare - share) > ROUNDING_MANY_PAIRS,
    );
    if (rounded.length) {
      return (
        <SettingsAlert
          variant="warning"
          title={rounded
            .map((r) => `Rounds to ${Math.round(r.actualShare)}% on ${r.asset}`)
            .join(", ")}
          description="The exchange only accepts whole steps of each coin. Larger orders stay closer to your setting."
        />
      );
    }
    // Pairs without a price yet are not vouched for.
    return rows.length === pairCount ? (
      <SettingsAlert
        variant="info"
        title={`Split works on all ${pairCount} pairs at this order size`}
      />
    ) : null;
  }

  if (row.base <= 0) {
    return (
      <SettingsAlert
        variant="warning"
        title={
          openDeal
            ? "Too small to split at this take profit"
            : `Too small to split. Use ${size(row, row.minSize)} or more`
        }
        description={`The share is less than one exchange step of ${plainAmount(row.step)} ${baseAsset}, so a deal of this size takes all profit in ${long ? quoteAsset : baseAsset}.`}
      />
    );
  }
  return (
    <>
      <SettingsAlert
        variant="info"
        title={`About ${plainAmount(row.base)} ${baseAsset} + ${plainAmount(row.quote)} ${quoteAsset}${openDeal ? "" : " per deal"}`}
        description={
          openDeal
            ? "Estimated at the take profit price, after fees."
            : "Estimated for a deal that closes on its base order, after fees. DCA orders make the profit larger and the split closer to your setting."
        }
      />
      {Math.abs(row.actualShare - share) > ROUNDING_ONE_PAIR && (
        <SettingsAlert
          variant="warning"
          title={`Rounds to ${Math.round(row.actualShare)}% ${baseAsset} at this ${openDeal ? "deal" : "order"} size`}
          description={`The exchange only accepts whole steps of ${plainAmount(row.step)} ${baseAsset}.${openDeal ? "" : ` From ${size(row, row.goodSize)} per order the split stays within ${ROUNDING_ONE_PAIR} points of ${share}%.`}`}
        />
      )}
    </>
  );
};
