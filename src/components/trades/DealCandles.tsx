import { memo } from 'react';

import { usePlotArea, useXAxisDomain, useYAxisDomain } from 'recharts';

import type { DealChartRow } from '@/utils/trades/dealChartSeries';

/**
 * Candlesticks for the deal card chart, drawn inside a recharts chart from its
 * plot area and axis domains. All candles go into four paths (wicks and
 * bodies, up and down), so the DOM stays the same size whatever the count.
 */
export const DealCandles = memo(function DealCandles({
  rows,
  toX,
  toAxis = (p: number) => p,
  padLeft,
  padRight,
  upColor,
  downColor,
}: {
  rows: readonly DealChartRow[];
  /** Candle open time → axis position; a candle is one unit wide. */
  toX: (ts: number) => number;
  /** Price → plotted value, when the axis has cuts. */
  toAxis?: (price: number) => number;
  /** The x-axis `padding`, which the plot area does not include. */
  padLeft: number;
  padRight: number;
  upColor: string;
  downColor: string;
}) {
  const plot = usePlotArea();
  const xDomain = useXAxisDomain();
  const yDomain = useYAxisDomain();
  if (!plot || !xDomain || !yDomain) return null;
  const [x0, x1] = xDomain.map(Number);
  const [y0, y1] = yDomain.map(Number);
  if (!(x1 > x0) || !(y1 > y0)) return null;

  const left = plot.x + padLeft;
  const width = plot.width - padLeft - padRight;
  const px = (x: number) => left + ((x - x0) / (x1 - x0)) * width;
  const py = (p: number) =>
    plot.y + plot.height - ((toAxis(p) - y0) / (y1 - y0)) * plot.height;

  const slot = width / (x1 - x0);
  const bodyW = Math.max(1, Math.min(9, slot * 0.7));
  const r = (n: number) => Math.round(n * 10) / 10;

  let upWick = '';
  let downWick = '';
  let upBody = '';
  let downBody = '';
  for (const row of rows) {
    const c = row.ohlc;
    if (!c) continue;
    const cx = px(toX(row.ts) + 0.5);
    if (cx < plot.x || cx > plot.x + plot.width) continue;
    const up = c.close >= c.open;
    const top = py(Math.max(c.open, c.close));
    // At least 1 px tall, so a flat candle still shows.
    const h = Math.max(1, py(Math.min(c.open, c.close)) - top);
    const wick = `M${r(cx)} ${r(py(c.high))}V${r(py(c.low))}`;
    const body = `M${r(cx - bodyW / 2)} ${r(top)}h${r(bodyW)}v${r(h)}h${r(-bodyW)}Z`;
    if (up) {
      upWick += wick;
      upBody += body;
    } else {
      downWick += wick;
      downBody += body;
    }
  }

  return (
    <g className="deal-candles" pointerEvents="none">
      <path d={upWick} stroke={upColor} strokeWidth={1} fill="none" />
      <path d={downWick} stroke={downColor} strokeWidth={1} fill="none" />
      <path d={upBody} fill={upColor} />
      <path d={downBody} fill={downColor} />
    </g>
  );
});
