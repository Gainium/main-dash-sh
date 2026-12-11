import { BotMarginTypeEnum } from '@/types';

/**
 * Spec 410 (main-app core/specs/410.combo-tp-price-move-floor.md): a combo
 * take profit must need at least this price move, in %. Mirrors
 * `COMBO_TP_MIN_PRICE_MOVE` in main-app `core/src/bot/utils.ts`; the server
 * enforces it, the form only explains it.
 */
export const COMBO_TP_MIN_PRICE_MOVE = 0.3;

/** The leverage the engine applies to take profit maths (dealMonitor.ts). */
export const comboTpEffectiveLeverage = (s: {
  futures?: boolean | null;
  marginType?: string | null;
  leverage?: number | string | null;
}): number => {
  if (!s.futures || s.marginType === BotMarginTypeEnum.inherit) {
    return 1;
  }
  const lev = Number(s.leverage ?? 1);
  return Number.isFinite(lev) && lev > 0 ? lev : 1;
};

/** Smallest take profit % a combo at this leverage may use. */
export const comboTpMinPerc = (leverage: number): number =>
  Math.round(COMBO_TP_MIN_PRICE_MOVE * leverage * 1000) / 1000;

/** Price move % a take profit needs at this leverage. */
export const comboTpPriceMove = (tpPerc: number, leverage: number): number =>
  Math.round((tpPerc / leverage) * 1000) / 1000;

/**
 * Spec 410 §3.3: the server checks the floor only when the take profit or the
 * leverage changes, so a bot saved below it stays editable. The form must not
 * flag (or rewrite) a value the server would accept.
 */
export const comboTpFloorUnchanged = (
  initial: { tp: number; lev: number } | null,
  tp: number,
  lev: number
): boolean =>
  initial !== null && initial.tp === tp && initial.lev === lev;

/**
 * What a combo take profit is worth. The engine measures it against the
 * deal's MARGIN: `usage.quote = position / leverage` (comboHelper), so the
 * target is tp% of the position divided by the leverage, not of the position.
 */
export const comboTpValue = (
  tpPerc: number,
  position: number,
  leverage: number
): number => ((tpPerc / 100) * position) / leverage;
