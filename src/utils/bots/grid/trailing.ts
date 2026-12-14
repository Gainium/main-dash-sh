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
}): { up?: string; down?: string } => {
  const out: { up?: string; down?: string } = {};
  const top = num(g.topPrice);
  const low = num(g.lowPrice);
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


export type TrailingBot = {
  settings?: {
    trailingUp?: boolean;
    trailingDown?: boolean;
    trailingUpLimit?: number | null;
    trailingDownLimit?: number | null;
  } | null;
  gridTrailing?: GridTrailingState | null;
};

const STOP_TEXT: Record<string, string> = {
  limit: 'reached your limit',
  minOrder: 'stopped: order size below the exchange minimum',
  balance: 'paused: not enough free balance for the next level',
};

export const gridTrailingSummary = (bot: TrailingBot) => {
  const s = bot.settings;
  if (!s?.trailingUp && !s?.trailingDown) return null;
  const st = bot.gridTrailing;
  return {
    up: !!s.trailingUp,
    down: !!s.trailingDown,
    movesUp: st?.movesUp ?? 0,
    levelsAddedDown: st?.levelsAddedDown ?? 0,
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
  if (t.down) {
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

