/**
 * Where a deal's bot-managed take profit and stop loss sit.
 *
 * A take profit or stop loss is often not an order on the exchange: the bot
 * watches the price and closes at market when it gets there (market close,
 * split close, every stop loss without a resting stop order). Those levels are
 * worked out here from the deal's own settings, with the engine's rules, so a
 * card can show them when no TP/SL order exists.
 *
 * DCA deals: TP = average × (1 ± TP %) moved by the round-trip fee (spot only),
 * or the fixed TP price; SL = reference price × (1 ± (SL % + round-trip fee)),
 * or the fixed SL price, the reference being the average unless the deal bases
 * its stop on the start price. With several targets, the next one the price
 * has not passed. A level that moves on its own (trailing stop loss) or that
 * closes on something other than price (an indicator, a webhook) is left out.
 *
 * Combo deals close when the deal's own P&L reaches the TP or SL %, so for
 * them only the % is returned and the caller places it on its own P&L scale.
 */

export interface ExitTarget {
  target?: string | number | null;
  fixed?: string | number | null;
}

export interface ExitSettings {
  useTp?: boolean | null;
  tpPerc?: string | number | null;
  trailingTp?: boolean | null;
  useMultiTp?: boolean | null;
  multiTp?: ExitTarget[] | null;
  useFixedTPPrices?: boolean | null;
  fixedTpPrice?: string | number | null;
  dealCloseCondition?: string | null;
  useSl?: boolean | null;
  slPerc?: string | number | null;
  trailingSl?: boolean | null;
  moveSL?: boolean | null;
  useMultiSl?: boolean | null;
  multiSl?: ExitTarget[] | null;
  useFixedSLPrices?: boolean | null;
  fixedSlPrice?: string | number | null;
  dealCloseConditionSL?: string | null;
  baseSlOn?: string | null;
  futures?: boolean | null;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const positive = (v: number | null): number | null =>
  v !== null && Number.isFinite(v) && v > 0 ? v : null;

/** Closes on price (the default) rather than an indicator, webhook, … */
const closesOnPrice = (condition: string | null | undefined): boolean =>
  !condition || condition === 'tp';

/** The next level the price reaches in `ahead` direction (+1 up, -1 down). */
function nextAhead(
  prices: number[],
  current: number | null,
  ahead: 1 | -1
): number | null {
  const valid = prices.filter((p) => p > 0);
  const pending =
    current === null
      ? valid
      : valid.filter((p) => (ahead > 0 ? p > current : p < current));
  if (!pending.length) return null;
  return ahead > 0 ? Math.min(...pending) : Math.max(...pending);
}

export interface DcaExitInput {
  settings: ExitSettings | null | undefined;
  avgPrice: number;
  initialPrice?: number | null;
  currentPrice: number | null;
  isLong: boolean;
  /** The user's fee for this pair as a fraction (0.001 = 0.1 %). */
  fee?: number | null;
}

export function projectDcaExitLevels({
  settings: s,
  avgPrice,
  initialPrice,
  currentPrice,
  isLong,
  fee,
}: DcaExitInput): { tp?: number; sl?: number } {
  const out: { tp?: number; sl?: number } = {};
  if (!s || !(avgPrice > 0)) return out;
  const dir = isLong ? 1 : -1;
  const f = Math.max(0, fee ?? 0);
  // The engine leaves the fee out of a futures take profit's price.
  const tpFee = s.futures ? 0 : f;

  if (s.useTp && closesOnPrice(s.dealCloseCondition)) {
    const fixedOn = !!s.useFixedTPPrices;
    const tpAt = (perc: number | null, fixed: number | null) =>
      fixedOn && positive(fixed) !== null
        ? positive(fixed)
        : perc !== null
          ? positive(
              avgPrice * (1 + dir * (perc / 100)) * (1 + dir * tpFee * 2)
            )
          : null;
    const tp = s.useMultiTp
      ? nextAhead(
          (s.multiTp ?? [])
            .map((t) => tpAt(num(t.target), num(t.fixed)))
            .filter((p): p is number => p !== null),
          currentPrice,
          isLong ? 1 : -1
        )
      : tpAt(num(s.tpPerc), num(s.fixedTpPrice));
    if (tp !== null) out.tp = tp;
  }

  if (s.useSl && !s.trailingSl && closesOnPrice(s.dealCloseConditionSL)) {
    const fixedOn = !!s.useFixedSLPrices;
    const ref =
      s.baseSlOn &&
      s.baseSlOn !== 'avg' &&
      !s.moveSL &&
      positive(initialPrice ?? null)
        ? (initialPrice as number)
        : avgPrice;
    const slAt = (perc: number | null, fixed: number | null) => {
      if (fixedOn && positive(fixed) !== null) return positive(fixed);
      if (perc === null) return null;
      const move = perc / 100 + f * 2;
      return positive(isLong ? ref * (1 + move) : ref * (1 - move));
    };
    const sl = s.useMultiSl
      ? nextAhead(
          (s.multiSl ?? [])
            .map((t) => slAt(num(t.target), num(t.fixed)))
            .filter((p): p is number => p !== null),
          currentPrice,
          isLong ? -1 : 1
        )
      : slAt(num(s.slPerc), num(s.fixedSlPrice));
    if (sl !== null) out.sl = sl;
  }
  return out;
}

/** A combo deal's TP / SL as the P&L % its engine closes at. */
export function projectComboExitRoi(s: ExitSettings | null | undefined): {
  tp?: number;
  sl?: number;
} {
  const out: { tp?: number; sl?: number } = {};
  if (!s) return out;
  const tp = num(s.tpPerc);
  const sl = num(s.slPerc);
  if (s.useTp && closesOnPrice(s.dealCloseCondition) && tp !== null && tp > 0) {
    out.tp = tp;
  }
  if (
    s.useSl &&
    !s.trailingSl &&
    closesOnPrice(s.dealCloseConditionSL) &&
    sl !== null &&
    sl < 0
  ) {
    out.sl = sl;
  }
  return out;
}
