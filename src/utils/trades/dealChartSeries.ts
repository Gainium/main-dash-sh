import type { OrderData } from '@/types';

export interface Ohlc {
  open: number;
  high: number;
  low: number;
  close: number;
}

/** One price point of the deal chart (a candle, or the live tail). */
export interface SeriesPricePoint {
  ts: number;
  price: number;
  time: string;
  ohlc?: Ohlc | null;
}

/** The fills of one side inside one candle, drawn as a single marker. */
export interface FillGroup {
  /** Quantity-weighted mean fill time: stays inside the candle. */
  ts: number;
  /** Quantity-weighted mean fill price: where the marker sits. */
  price: number;
  count: number;
  qty: number;
  /** Order value (Σ price × qty), which sizes the marker's ring. */
  notional: number;
}

/**
 * A row of the sparkline: either a price point (`price` set) or a fill marker
 * (`buy` / `sell` set, `price` null). Keeping both in one ts-sorted array lets
 * every series share one numeric time axis, so a marker sits at the moment
 * and price the order really filled, not on the next candle's close.
 */
export interface DealChartRow {
  ts: number;
  time: string;
  price: number | null;
  /** The candle opening at `ts`; null on marker rows and the live tail. */
  ohlc: Ohlc | null;
  /** Evolving take-profit at this moment (DCA only), else null. */
  tp: number | null;
  buy: FillGroup | null;
  sell: FillGroup | null;
  /** Marker y-values, read by the marker series. */
  buyMarker: number | null;
  sellMarker: number | null;
}

interface Fill {
  ts: number;
  price: number;
  qty: number;
}

function filledOn(orders: readonly OrderData[], side: 'BUY' | 'SELL'): Fill[] {
  const out: Fill[] = [];
  for (const o of orders) {
    if (o.side !== side || String(o.status).toUpperCase() !== 'FILLED') {
      continue;
    }
    const ts = Number(o.updateTime || o.time || 0);
    const price = Number(o.price);
    const qty = Number(o.executedQty || o.origQty || 0);
    if (ts > 0 && Number.isFinite(price) && price > 0 && qty > 0) {
      out.push({ ts, price, qty });
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

/** Groups fills per candle so a busy grid draws one marker per candle and
 *  side, not one per order. Fills before `from` are left out. */
export function groupFills(
  fills: readonly Fill[],
  intervalMs: number,
  from: number
): FillGroup[] {
  const buckets = new Map<
    number,
    { tsQty: number; cost: number; qty: number; count: number }
  >();
  for (const f of fills) {
    if (f.ts < from) continue;
    const key = Math.floor(f.ts / intervalMs);
    const b = buckets.get(key) ?? { tsQty: 0, cost: 0, qty: 0, count: 0 };
    b.tsQty += f.ts * f.qty;
    b.cost += f.price * f.qty;
    b.qty += f.qty;
    b.count += 1;
    buckets.set(key, b);
  }
  return [...buckets.values()]
    .map((b) => ({
      ts: Math.round(b.tsQty / b.qty),
      price: b.cost / b.qty,
      count: b.count,
      qty: b.qty,
      notional: b.cost,
    }))
    .sort((a, b) => a.ts - b.ts);
}

/**
 * Builds the card sparkline's rows: candle closes, fill markers at their real
 * time and price, and (for DCA) the take-profit stepping as entries fill.
 *
 * The take-profit is the running average of every entry fill (in or before the
 * window) times `1 + tpPct`, scaled so its final value equals the deal's real
 * average entry — fees and rounding would otherwise leave a jump at the end.
 */
export function buildDealChartRows({
  priceData,
  orders,
  isLong,
  intervalMs,
  windowStart,
  entryPrice,
  tpPrice,
  formatTime,
}: {
  priceData: readonly SeriesPricePoint[];
  orders: readonly OrderData[];
  isLong: boolean;
  intervalMs: number;
  windowStart: number;
  /** The deal's real current average entry. */
  entryPrice: number;
  /** The open take-profit price, when the TP curve should be drawn. */
  tpPrice: number | null;
  formatTime: (ts: number) => string;
}): DealChartRow[] {
  const buyFills = filledOn(orders, 'BUY');
  const sellFills = filledOn(orders, 'SELL');
  const entryFills = isLong ? buyFills : sellFills;

  const rows: DealChartRow[] = priceData.map((p) => ({
    ts: p.ts,
    time: p.time,
    price: p.price,
    ohlc: p.ohlc ?? null,
    tp: null,
    buy: null,
    sell: null,
    buyMarker: null,
    sellMarker: null,
  }));

  const lastTs = priceData.length
    ? priceData[priceData.length - 1].ts
    : Infinity;
  const addMarkers = (groups: FillGroup[], side: 'buy' | 'sell') => {
    for (const g of groups) {
      if (g.ts > lastTs) continue;
      rows.push({
        ts: g.ts,
        time: formatTime(g.ts),
        price: null,
        ohlc: null,
        tp: null,
        buy: side === 'buy' ? g : null,
        sell: side === 'sell' ? g : null,
        buyMarker: side === 'buy' ? g.price : null,
        sellMarker: side === 'sell' ? g.price : null,
      });
    }
  };
  addMarkers(groupFills(buyFills, intervalMs, windowStart), 'buy');
  addMarkers(groupFills(sellFills, intervalMs, windowStart), 'sell');

  rows.sort((a, b) => a.ts - b.ts);
  // The axis looks rows up by ts, so every ts must be unique.
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i].ts <= rows[i - 1].ts) rows[i].ts = rows[i - 1].ts + 1;
  }

  const tpPct =
    tpPrice !== null && entryPrice > 0 ? tpPrice / entryPrice - 1 : null;
  if (tpPct !== null && entryFills.length > 0) {
    let totalCost = 0;
    let totalQty = 0;
    for (const f of entryFills) {
      totalCost += f.price * f.qty;
      totalQty += f.qty;
    }
    const reconAvg = totalQty > 0 ? totalCost / totalQty : 0;
    const scale = reconAvg > 0 ? entryPrice / reconAvg : 1;
    let fi = 0;
    let cost = 0;
    let qty = 0;
    for (const row of rows) {
      while (fi < entryFills.length && entryFills[fi].ts <= row.ts) {
        cost += entryFills[fi].price * entryFills[fi].qty;
        qty += entryFills[fi].qty;
        fi += 1;
      }
      row.tp = qty > 0 ? (cost / qty) * scale * (1 + tpPct) : null;
    }
  }

  return rows;
}

/**
 * The median single filled order's value (price × qty): the reference a fill
 * marker's ring is sized against, as on the TradingView chart. 0 = none.
 */
export function typicalFillNotional(orders: readonly OrderData[]): number {
  const values = [...filledOn(orders, 'BUY'), ...filledOn(orders, 'SELL')]
    .map((f) => f.price * f.qty)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const mid = Math.floor(values.length / 2);
  return values.length % 2
    ? values[mid]
    : (values[mid - 1] + values[mid]) / 2;
}

/** Evenly spaced time ticks for the sparkline's x-axis. */
export function timeTicks(start: number, end: number, count = 5): number[] {
  if (!(end > start)) return [start];
  return Array.from({ length: count }, (_, i) =>
    Math.round(start + ((end - start) * i) / (count - 1))
  );
}
