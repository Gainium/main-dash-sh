/** Main-app spec 430: grid trailing helpers for the form, table, drawer and chart. */
import type { GridTrailingState } from '@/types';

const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

export const gridTrailingFieldErrors = (g: {
  trailingUp?: boolean;
  trailingUpLimit?: number | string | null;
  trailingDown?: boolean;
  trailingDownLimit?: number | string | null;
  topPrice?: number | string;
  lowPrice?: number | string;
  tpSl?: boolean;
  tpSlCondition?: string;
  tpTopPrice?: number | string;
  sl?: boolean;
  slCondition?: string;
  slLowPrice?: number | string;
  futures?: boolean;
  futuresStrategy?: string;
}): { up?: string; down?: string } => {
  const out: { up?: string; down?: string } = {};
  const top = num(g.topPrice);
  const low = num(g.lowPrice);
  if (g.futures) return futuresFieldErrors(g, top, low);
  if (g.trailingUp) {
    const limit = num(g.trailingUpLimit);
    if (limit > 0 && limit <= top) out.up = 'Must be above the top price';
    else if (g.tpSl && g.tpSlCondition === 'priceReached') {
      const tp = num(g.tpTopPrice);
      if (!(limit > 0)) out.up = 'Set a limit at or below your take profit price';
      else if (tp > 0 && limit > tp)
        out.up = 'Must be at or below your take profit price';
    }
  }
  if (g.trailingDown) {
    const floor = num(g.trailingDownLimit);
    if (!(floor > 0)) out.down = 'Set the lowest price to extend to';
    else if (floor >= low) out.down = 'Must be below the low price';
    else if (g.sl && g.slCondition === 'priceReached') {
      const sl = num(g.slLowPrice);
      if (sl > 0 && floor < sl) out.down = 'Must be at or above your stop loss price';
    }
  }
  return out;
};

/**
 * Spec 433: futures need both limits, inside the price stops. SHORT grids
 * keep take profit below (tpTopPrice) and stop loss above (slLowPrice).
 */
const futuresFieldErrors = (
  g: Parameters<typeof gridTrailingFieldErrors>[0],
  top: number,
  low: number
): { up?: string; down?: string } => {
  const out: { up?: string; down?: string } = {};
  const short = g.futuresStrategy === 'SHORT';
  const tp = g.tpSl && g.tpSlCondition === 'priceReached' ? num(g.tpTopPrice) : NaN;
  const sl = g.sl && g.slCondition === 'priceReached' ? num(g.slLowPrice) : NaN;
  const above = short ? { p: sl, name: 'stop loss' } : { p: tp, name: 'take profit' };
  const below = short ? { p: tp, name: 'take profit' } : { p: sl, name: 'stop loss' };
  if (g.trailingUp) {
    const limit = num(g.trailingUpLimit);
    if (!(limit > 0)) out.up = 'Set the highest price to move to';
    else if (limit <= top) out.up = 'Must be above the top price';
    else if (above.p > 0 && limit > above.p) out.up = `Must be at or below your ${above.name} price`;
  }
  if (g.trailingDown) {
    const limit = num(g.trailingDownLimit);
    if (!(limit > 0)) out.down = 'Set the lowest price to move to';
    else if (limit >= low) out.down = 'Must be below the low price';
    else if (below.p > 0 && limit < below.p) out.down = `Must be at or above your ${below.name} price`;
  }
  return out;
};


export type TrailingBot = {
  settings?: {
    trailingUp?: boolean;
    trailingDown?: boolean;
    trailingUpLimit?: number | null;
    trailingDownLimit?: number | null;
    futures?: boolean | null;
  } | null;
  gridTrailing?: GridTrailingState | null;
};

const STOP_TEXT: Record<string, string> = {
  limit: 'reached your limit',
  minOrder: 'stopped: order size below the exchange minimum',
  balance: 'paused: not enough free balance for the next level',
  leverage: 'paused: the position would pass the leverage limit',
};

export const gridTrailingSummary = (bot: TrailingBot) => {
  const s = bot.settings;
  if (!s?.trailingUp && !s?.trailingDown) return null;
  const st = bot.gridTrailing;
  return {
    up: !!s.trailingUp,
    down: !!s.trailingDown,
    futures: !!s.futures,
    movesUp: st?.movesUp ?? 0,
    movesDown: st?.movesDown ?? 0,
    levelsAddedDown: st?.levelsAddedDown ?? 0,
    /** Down count: shifts on futures, added levels on spot. */
    downCount: (st?.movesDown ?? 0) + (st?.levelsAddedDown ?? 0),
    extraQuote: st?.extraQuote ?? 0,
    stopped: st?.stopped ?? null,
  };
};

export const gridTrailingTooltip = (
  bot: TrailingBot,
  quoteAsset?: string | undefined
): string => {
  const t = gridTrailingSummary(bot);
  if (!t) return '';
  const lines: string[] = [];
  if (t.up) {
    const stop = t.stopped?.dir === 'up' ? `, ${STOP_TEXT[t.stopped.reason]}` : '';
    lines.push(`Trailing up: moved up ${t.movesUp} time${t.movesUp === 1 ? '' : 's'}${stop}`);
  }
  if (t.down && (t.futures || t.movesDown > 0)) {
    const stop = t.stopped?.dir === 'down' ? `, ${STOP_TEXT[t.stopped.reason]}` : '';
    lines.push(`Trailing down: moved down ${t.movesDown} time${t.movesDown === 1 ? '' : 's'}${stop}`);
  } else if (t.down) {
    const stop = t.stopped?.dir === 'down' ? `, ${STOP_TEXT[t.stopped.reason]}` : '';
    const funds =
      t.extraQuote > 0
        ? ` with ${+t.extraQuote.toFixed(2)}${quoteAsset ? ` ${quoteAsset}` : ''} extra funds`
        : '';
    lines.push(
      `Trailing down: ${t.levelsAddedDown} level${t.levelsAddedDown === 1 ? '' : 's'} added below the start${funds}${stop}`
    );
  }
  return lines.join('\n');
};

