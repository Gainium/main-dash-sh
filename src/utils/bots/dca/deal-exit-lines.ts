import {
  BotOrderSideEnum,
  DCADealStatusEnum,
  DCAOrderTypeEnum,
  StrategyEnum,
  type DCABotSettings,
  type DCADeals,
  type DCAGrid,
} from "@/types";
import {
  comboStopLossPrice,
  comboTakeProfitPrice,
} from "@/utils/bots/dca/combo-take-profit";
import {
  dealStrategy,
  getDealSl,
  getDealTrailing,
  mergeDealSettings,
} from "@/utils/deals/trailing";

/**
 * Chart lines for the exits an open deal will actually close on.
 *
 * The deal chart otherwise draws only orders that are RESTING on the exchange
 * plus the projected DCA ladder. That is empty for every exit the engine
 * manages itself: with trailing TP on, no TP order is ever placed (the engine
 * market-closes on its own trailing level), and stop losses are evaluated in
 * the worker rather than rested as orders. So a deal riding a trailing take
 * profit showed nothing on the chart except its breakeven line.
 *
 * Mirrors legacy main-dash's terminal chart (`components/terminal/index.tsx`),
 * which drew exactly two of these: the trailing-TP activation price while the
 * deal has not armed yet, and `trailingLevel` once it has.
 *
 * Lines the engine has ARMED render solid; ones it is still waiting on render
 * grey, the same treatment the projected DCA ladder already gets — so "this
 * will close the deal now" never looks the same as "this might, later".
 *
 * @param deal        raw deal (NOT the lossy `TradeDetails`).
 * @param botSettings the bot's settings — merged under the deal's own snapshot.
 * @param takerFee    taker fee rate (e.g. 0.001); the engine adds `2 * taker`
 *                    to every threshold as the round-trip displacement.
 * @param existingPrices prices already drawn from real resting orders, so a
 *                    computed line never doubles up on one the exchange holds.
 * @param options.isCombo combo exits are solved from the deal's P&L.
 * @param options.makerFee maker fee rate the engine prices a combo exit with.
 */
export function buildDealExitLines(
  deal: DCADeals | null | undefined,
  botSettings: Partial<DCABotSettings> | undefined,
  takerFee = 0,
  existingPrices: number[] = [],
  {
    isCombo = false,
    makerFee = 0,
  }: { isCombo?: boolean; makerFee?: number } = {},
): DCAGrid[] {
  if (!deal || deal.status !== DCADealStatusEnum.open) return [];

  const settings = mergeDealSettings(botSettings, deal);
  // Direction comes from the deal when the merged settings don't carry one — a
  // terminal deal has no bot settings at all, and no deal's own settings
  // snapshot has ever had a `strategy` key (bug #642).
  const strategy = dealStrategy(deal, settings);
  const isLong = strategy === StrategyEnum.long;
  const exitSide = isLong ? BotOrderSideEnum.sell : BotOrderSideEnum.buy;
  const pair = deal.symbol?.symbol ?? "";

  // A resting order within 0.05% counts as "already on the chart" — the
  // computed price carries fee displacement the exchange copy does not.
  const isDuplicate = (price: number) =>
    existingPrices.some((p) => p > 0 && Math.abs(p - price) / price < 0.0005);

  const lines: DCAGrid[] = [];
  const push = (
    price: number,
    label: string,
    type: DCAOrderTypeEnum,
    armed: boolean,
    side: BotOrderSideEnum = exitSide,
    // Spec 408: a trailing wait has no exchange copy, so a nearby resting
    // order (a combo grid order, say) must not hide it.
    dedupe = true,
  ) => {
    if (!Number.isFinite(price) || price <= 0 || (dedupe && isDuplicate(price)))
      return;
    lines.push({
      qty: 0,
      price,
      side,
      id: `deal-exit-${type}-${label}-${deal._id}`,
      type,
      label,
      noLabel: false,
      draggable: false,
      pair,
      strategy,
      ...(deal.exchange ? { exchange: deal.exchange } : {}),
      // `grey` is the chart's existing "projected, not live" treatment.
      ...(armed ? {} : { grey: true, greyLabel: label }),
    });
  };

  // Spec 408 §4.2: DCA levels reached and trailing. Nothing is on the
  // exchange for them; this is the price that sends them.
  const dcaTrailLevels = deal.dcaTrail?.levels ?? [];
  if (dcaTrailLevels.length && (deal.dcaTrail?.trigger ?? 0) > 0) {
    push(
      deal.dcaTrail?.trigger ?? 0,
      `Trailing DCA order${dcaTrailLevels.length > 1 ? "s" : ""} ${dcaTrailLevels.join(", ")}`,
      DCAOrderTypeEnum.dca,
      true,
      isLong ? BotOrderSideEnum.buy : BotOrderSideEnum.sell,
      false,
    );
  }

  // Spec 408 §6.3: a combo trails its NET PROFIT, not the price, so the
  // price-based trailing line below would be wrong for it. Once armed the
  // engine stores the price the trail closes at on the deal as it stands.
  const trailing = isCombo
    ? { active: false, pending: false, level: 0, armPrice: 0, description: "" }
    : getDealTrailing(deal, settings, takerFee);
  // A fire level at or under 0 is not reachable yet (the trail disarms at
  // break-even), so there is no close price to draw.
  if (
    isCombo &&
    deal.comboTrail?.peak != null &&
    (deal.comboTrail.fireAt ?? 0) > 0
  ) {
    push(
      deal.comboTrail.firePrice ?? 0,
      `Trailing take profit (${+(deal.comboTrail.fireAt ?? 0).toFixed(2)}%)`,
      DCAOrderTypeEnum.tp,
      true,
      exitSide,
      false,
    );
  }
  // A plain combo take profit: the engine closes the whole deal at this price.
  // It moves with every fill and funding payment, so it is solved from the deal
  // on each update rather than stored.
  if (isCombo) {
    push(
      comboTakeProfitPrice(deal, settings, makerFee),
      `Take profit (${+Number(settings.tpPerc ?? 0).toFixed(2)}%)`,
      DCAOrderTypeEnum.tp,
      true,
      exitSide,
      false,
    );
  }
  if (trailing.active) {
    // The live trailing stop. This is the price the deal exits at right now, so
    // it is the single most useful line on the chart while trailing is armed.
    push(trailing.level, trailing.description, DCAOrderTypeEnum.tp, true);
  } else if (trailing.pending) {
    // Not armed yet — show where trailing STARTS, so the user can see how far
    // price still has to run. Legacy parity: "Trailing take profit start".
    push(
      trailing.armPrice,
      "Trailing take profit start",
      DCAOrderTypeEnum.tp,
      false,
    );
  }

  // A combo stop is a percentage of the deal's P&L too, not a price move from
  // the average, so the price-based stop below would be drawn far off.
  if (isCombo) {
    push(
      comboStopLossPrice(deal, settings, makerFee),
      "Stop loss",
      DCAOrderTypeEnum.sl,
      true,
      exitSide,
      false,
    );
    return lines;
  }

  const sl = getDealSl(deal, settings, takerFee);
  if (sl.price > 0) {
    push(sl.price, sl.label, DCAOrderTypeEnum.sl, sl.moveSlActivated);
  }
  // Multiple stop-loss targets: the ones after the current stop.
  sl.laterPrices.forEach((price, i) =>
    push(price, `Stop loss ${i + 2}`, DCAOrderTypeEnum.sl, false),
  );
  if (sl.moveSlTriggerPrice > 0) {
    // Move SL leaves no trace until it fires — it just rewrites `slPerc`. Show
    // the trigger so "my stop jumps to +X% at this price" is visible up front.
    push(
      sl.moveSlTriggerPrice,
      "Move stop loss trigger",
      DCAOrderTypeEnum.sl,
      false,
    );
  }

  return lines;
}
