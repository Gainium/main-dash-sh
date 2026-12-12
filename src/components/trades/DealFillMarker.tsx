import {
  FILL_MARKER_DEFAULT_PX,
  fillMarkerSize,
} from '@/components/widgets/shared/TradingViewChart/fillMarkers';

/** Card markers are the TradingView chart's markers scaled to card size. */
const CARD_SCALE = 0.7;

// The TradingView chart's fill colours (see TradingViewChart/transactions.ts).
const BUY_SOLID = '#00ff00';
const SELL_SOLID = '#ff0040';
const BUY_RING = 'rgba(0, 255, 0, 0.55)';
const SELL_RING = 'rgba(255, 0, 64, 0.55)';

/**
 * A fill marker drawn like the TradingView chart's: a hollow, translucent ring
 * sized by the order's value against the deal's typical order, around a small
 * solid caret (up = buy, down = sell). The ring is thin and open, so the
 * candle under a large order stays visible.
 */
export function DealFillMarker({
  cx,
  cy,
  side,
  notional,
  reference,
  sizeByValue,
}: {
  cx: number;
  cy: number;
  side: 'buy' | 'sell';
  notional: number;
  reference: number;
  sizeByValue: boolean;
}) {
  const size =
    (sizeByValue
      ? fillMarkerSize(notional, reference)
      : FILL_MARKER_DEFAULT_PX) * CARD_SCALE;
  const isBuy = side === 'buy';
  const ringWidth = Math.max(1.5, size * 0.11);
  const radius = size * 0.43 - ringWidth / 2;
  // Caret: 7 px wide, 4 px tall, pointing up for a buy, down for a sell.
  const w = 3.5;
  const h = isBuy ? -2 : 2;
  const caret = `M${cx - w} ${cy - h}L${cx + w} ${cy - h}L${cx} ${cy + h}Z`;
  return (
    <g pointerEvents="none">
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill="none"
        stroke={isBuy ? BUY_RING : SELL_RING}
        strokeWidth={ringWidth}
      />
      <path d={caret} fill={isBuy ? BUY_SOLID : SELL_SOLID} />
    </g>
  );
}
