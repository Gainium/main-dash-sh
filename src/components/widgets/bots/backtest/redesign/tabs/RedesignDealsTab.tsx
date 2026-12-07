/**
 * RedesignDealsTab.tsx — Direction-B "Split inspector" for the redesigned
 * backtest results modal. Recreates the prototype `directionB.jsx` visual
 * output against the REAL design tokens + the {@link BacktestViewModel},
 * but FULLY INTERACTIVE (the prototype was static):
 *
 *  - Left: a scrollable RAIL listing every deal (no, pair, outcome dot,
 *    DCA order filled/max, duration, P&L % + USD). Clicking a row selects it; the
 *    active row reads via surface elevation (`bg-popover`) + a thin primary
 *    ring (no heavy border, per DESIGN_SYSTEM §3). Its header
 *    (`DealRailControls`) sorts, filters (outcome tabs + ranges) and exports
 *    the shown deals as CSV; prev/next follow the shown order.
 *  - Right: deal header (status chip, time range, working prev/next + "N/total"),
 *    the per-deal price chart (a real `TradingViewChart` embed showing candles,
 *    buy/sell execution markers, and DCA/avg/TP lines via `dealToTradingView`),
 *    a deal-detail panel, and the DCA-order ladder (Entry row + each DCA order rung).
 *
 * The modal body is the card-level surface (`bg-card`), so these inner blocks
 * are `bg-muted` insets (`<Inset>`), NOT `<Card>` (which is also `bg-card` and
 * would collapse into the body in both themes — identical white in light mode,
 * and a wrong-direction recessed step in dark mode). `bg-muted` reads as a
 * proper same-level inset above the card body in both themes per
 * DESIGN_SYSTEM §2 (card-inside-card via a muted inner fill).
 *
 *  State: the selected deal index lives in `useState`, defaulting to the
 *  deepest-laddered loss (best showcase of the ladder) exactly as the
 *  prototype picks `sel`. Prev/next buttons and ArrowLeft/ArrowRight keyboard
 *  navigation move the selection; the key handler is scoped so it never fires
 *  while the user is typing in an input/textarea/contentEditable.
 *
 * Light + dark safe (all colors come from tokens / chart inline vars). No
 * stray borders — only the rail-header / detail hairline dividers
 * (`border-border/60`) and input/focus rings, per the borders policy.
 */

import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { formatUsdAsReporting } from '@/utils/reportingCurrency';
import { formatPairPrice } from '@/utils/formatters';

import TradingViewChart, {
  type TradingViewChartRef,
} from '@/components/widgets/shared/TradingViewChart/TradingViewChart';
import CoinPair from '@/components/widgets/shared/CoinPair';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import {
  type ClipCandle,
  dealFrameFits,
  dealToTradingView,
  intervalToResolution,
} from '../dealToTradingView';
import type { BacktestViewModel, DealVM } from '../viewModel';
import Candles from '@/utils/candles';
import { timeIntervalMap, type ExchangeIntervals } from '@/types';
import type {
  BacktestDealFocus,
  BacktestDealsExtension,
} from '@/lib/extensions/backtestSources';
import logger from '@/lib/loggerInstance';
import { toast } from '@/lib/toast';
import {
  chartIndicatorsContextFromSettings,
  convertIndicatorConfigsToChart,
  selectActiveChartIndicators,
} from '@/utils/indicators/chartIndicatorUtils';
import { chartIntervalToFollow } from '@/utils/indicators/chartIntervalSync';

import {
  DEFAULT_DEAL_SORT,
  EMPTY_DEAL_FILTERS,
  dealsToCsv,
  visibleDealIndices,
  type DealFilters,
  type DealOutcomeFilter,
  type DealSort,
} from '../dealListControls';
import { DealRailControls } from './DealRailControls';

// ── formatters (mirror the prototype's GX.fmt* helpers) ─────────────────────

const fmtUsd = (v: number, d = 2): string =>
  formatUsdAsReporting(v, { decimals: d });

/** A price at the pair's precision (adaptive decimals when it is unknown). */
const fmtPx = (v: number | null, pricePrecision?: number): string =>
  v == null ? '—' : formatPairPrice(v, pricePrecision);

const fmtPct = (v: number, d = 2): string =>
  (v > 0 ? '+' : '') + v.toFixed(d) + '%';

const fmtDur = (h: number): string => {
  const days = Math.floor(h / 24);
  const hh = Math.round(h % 24);
  return (days ? days + 'd ' : '') + hh + 'h';
};

const fmtTime = (t: number | null): string =>
  t == null
    ? '—'
    : new Date(t).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

/** Token color for a deal outcome (profit / loss / neutral). */
function outColor(out: DealVM['out']): string {
  return out === 'win'
    ? 'var(--color-profit)'
    : out === 'loss'
      ? 'var(--color-loss)'
      : 'var(--color-muted-foreground)';
}

/** Tailwind text-color class for a deal outcome. */
function outTextClass(out: DealVM['out']): string {
  return out === 'win'
    ? 'text-profit'
    : out === 'loss'
      ? 'text-loss'
      : 'text-muted-foreground';
}

/**
 * Text color for a deal's P&L figure. Open deals show *unrealized* P&L, so
 * they colour by the sign of that value (and stay neutral at exactly 0);
 * closed deals colour by their win/loss outcome.
 */
function pnlTextClass(deal: DealVM): string {
  if (deal.out === 'open') {
    return deal.pnlPerc > 0
      ? 'text-profit'
      : deal.pnlPerc < 0
        ? 'text-loss'
        : 'text-muted-foreground';
  }
  return outTextClass(deal.out);
}

/**
 * Pick the default selected deal: the loss with the deepest filled ladder
 * (best showcase for the DCA-order panel), falling back to the deal with
 * the most filled rungs overall, then index 0. Ported from prototype `DealsB`.
 */
function pickDefaultIndex(deals: DealVM[]): number {
  let sel = 0;
  let bestFill = -1;
  deals.forEach((d, i) => {
    if (d.out === 'loss' && d.filled > bestFill) {
      bestFill = d.filled;
      sel = i;
    }
  });
  if (bestFill < 0) {
    deals.forEach((d, i) => {
      if (d.filled > bestFill) {
        bestFill = d.filled;
        sel = i;
      }
    });
  }
  return sel;
}

/** The candle holding `time` (its open ≤ time < next open), else nearest. */
function barAt(candles: ClipCandle[], time: number): ClipCandle | null {
  let lo = 0;
  let hi = candles.length - 1;
  if (hi < 0) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const c = candles[mid];
    if (c && candleTime(c) <= time) lo = mid;
    else hi = mid - 1;
  }
  return candles[lo] ?? null;
}

function candleTime(c: ClipCandle): number {
  return c.time < 1e12 ? c.time * 1000 : c.time;
}

// ── inset panel ───────────────────────────────────────────────────────────--

/**
 * A `bg-muted` rounded inset — the same-level inner fill that sits above the
 * card-level modal body. Replaces `<Card>` here so the inner blocks don't
 * collapse into the body (see file header). No border, no shadow; surface
 * contrast carries it.
 */
function Inset({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('rounded-xl bg-muted', className)}>{children}</div>
  );
}

// ── rail row ────────────────────────────────────────────────────────────────

interface RailRowProps {
  deal: DealVM;
  active: boolean;
  onSelect: () => void;
  badge?: ReactNode;
}

function RailRow({ deal, active, onSelect, badge }: RailRowProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors',
        active
          ? 'bg-popover ring-1 ring-primary'
          : 'hover:bg-foreground/[0.04]',
      )}
    >
      <span className="w-6 shrink-0 text-xs font-bold tabular-nums text-muted-foreground/70">
        {deal.no}
      </span>
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ background: outColor(deal.out) }}
      />
      <span className="min-w-0 flex-1">
        {deal.pair ? (
          <CoinPair
            pair={deal.pair}
            iconSize="sm"
            layout="horizontal"
            textVariant="symbol"
            className="text-sm font-semibold text-foreground"
          />
        ) : (
          <span className="block truncate text-sm font-semibold text-foreground">
            —
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums text-muted-foreground/70">
          {deal.filled}/{deal.maxDca} DCA · {fmtDur(deal.durationH)}
          {badge}
        </span>
      </span>
      <span className="text-right">
        <span
          className={cn(
            'block text-sm font-extrabold tabular-nums',
            pnlTextClass(deal),
          )}
        >
          {fmtPct(deal.pnlPerc)}
        </span>
        <span className="block text-xs tabular-nums text-muted-foreground/70">
          {fmtUsd(deal.pnlUsd)}
        </span>
      </span>
    </button>
  );
}

// ── detail row ──────────────────────────────────────────────────────────────

interface DetailRowProps {
  label: string;
  value: string;
  tone?: 'up' | 'down' | 'neutral';
}

function DetailRow({ label, value, tone = 'neutral' }: DetailRowProps) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5">
      <span className="shrink-0 text-sm text-muted-foreground">{label}</span>
      <span
        className={cn(
          'min-w-0 truncate text-right text-sm font-bold tabular-nums',
          tone === 'up'
            ? 'text-profit'
            : tone === 'down'
              ? 'text-loss'
              : 'text-foreground',
        )}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}

// ── ladder row ──────────────────────────────────────────────────────────────

interface LadderRowProps {
  lvl: string | number;
  dev: string;
  price: string;
  filled: boolean;
  label?: string;
}

function LadderRow({ lvl, dev, price, filled, label }: LadderRowProps) {
  return (
    <div
      className={cn(
        'grid grid-cols-[auto_1fr_1fr_auto] items-center gap-x-3.5 py-1.5',
        filled ? 'opacity-100' : 'opacity-45',
      )}
    >
      <span
        className={cn(
          'grid size-[18px] place-items-center rounded-[5px] text-xs font-extrabold',
          filled
            ? 'bg-primary/10 text-primary'
            : 'bg-foreground/[0.06] text-muted-foreground',
        )}
      >
        {lvl}
      </span>
      <span className="text-sm tabular-nums text-muted-foreground">
        {dev}
        {label ? ' · ' + label : ''}
      </span>
      <span className="text-right text-sm font-semibold tabular-nums text-foreground">
        {price}
      </span>
      <span
        className={cn(
          'text-right text-xs font-bold',
          filled ? 'text-profit' : 'text-muted-foreground/70',
        )}
      >
        {filled ? 'Filled' : '—'}
      </span>
    </div>
  );
}

// ── main tab ────────────────────────────────────────────────────────────────

export interface RedesignDealsTabProps {
  vm: BacktestViewModel;
  /** Extra markers, a card and deal badges (a result source's extension). */
  extension?: BacktestDealsExtension | undefined;
  /** Select this deal and frame the chart on this time. */
  focus?: BacktestDealFocus | null | undefined;
}

/** Index of the deal holding `time` (start ≤ time ≤ close), else -1. */
function dealIndexAt(deals: DealVM[], time: number): number {
  return deals.findIndex(
    (d) => d.startTime <= time && (d.closeTime == null || time <= d.closeTime),
  );
}

export function RedesignDealsTab({
  vm,
  extension,
  focus,
}: RedesignDealsTabProps) {
  const deals = vm.dealList;
  const total = deals.length;

  // `sel` is an ORIGINAL index into `deals` / `vm.raw.deals`; the rail's
  // sort + filters only change which indices are shown and in what order.
  const [sel, setSel] = useState<number>(() => pickDefaultIndex(deals));
  const [outcome, setOutcome] = useState<DealOutcomeFilter>('all');
  const [sort, setSort] = useState<DealSort>(DEFAULT_DEAL_SORT);
  const [filters, setFilters] = useState<DealFilters>(EMPTY_DEAL_FILTERS);

  const visible = useMemo(
    () => visibleDealIndices(deals, outcome, filters, sort),
    [deals, outcome, filters, sort],
  );
  const pos = visible.indexOf(sel);
  const shown = visible.length;

  const pairs = useMemo(
    () => [...new Set(deals.map((d) => d.pair).filter(Boolean))],
    [deals],
  );

  // Chart overlay visibility toggles (order lines / fill icons / extension
  // markers).
  const [showLines, setShowLines] = useState(true);
  const [showIcons, setShowIcons] = useState(true);
  const [showMarkers, setShowMarkers] = useState(true);

  // A focus request frames the chart on its time once the deal is shown.
  const focusTimeRef = useRef<number | null>(null);

  // Re-seat the selection and clear the rail controls on a new run. Keyed on
  // the result's own deal array: the parent rebuilds `vm` (and `dealList`)
  // whenever its settings object changes, which is not a new run.
  const runDeals = vm.raw.deals;
  useEffect(() => {
    setSel(pickDefaultIndex(deals));
    setOutcome('all');
    setSort(DEFAULT_DEAL_SORT);
    setFilters(EMPTY_DEAL_FILTERS);
    // `deals` is derived from `runDeals`; reset only when the run changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runDeals]);

  // A filter that hides the selected deal moves the selection to the first
  // deal still shown (the inspector keeps the old one while nothing matches).
  useEffect(() => {
    const first = visible[0];
    if (pos < 0 && first != null) setSel(first);
  }, [visible, pos]);

  // Keep the selected row in view when the order changes or prev/next moves.
  const railRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    railRef.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [sel, visible]);

  const exportCsv = useCallback(() => {
    try {
      const csv = dealsToCsv(visible.map((i) => deals[i] as DealVM));
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const name = (vm.pair || 'backtest').replace(/[^\w.-]+/g, '_');
      a.download = `backtest-deals-${name}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      logger.error('[RedesignDealsTab] CSV export failed', error);
      toast.error('Failed to export CSV');
    }
  }, [visible, deals, vm.pair]);

  useEffect(() => {
    if (!focus) return;
    let i = focus.dealId ? deals.findIndex((d) => d.id === focus.dealId) : -1;
    if (i < 0 && focus.time != null) i = dealIndexAt(deals, focus.time);
    focusTimeRef.current = focus.time;
    if (i >= 0 && !visible.includes(i)) {
      // The focused deal is filtered out — show every deal again.
      setOutcome('all');
      setFilters(EMPTY_DEAL_FILTERS);
    }
    if (i >= 0) setSel(i);
    if (focus.time != null && i < 0) {
      chartRef.current?.centerAtTimestampMs(focus.time - 1, focus.time + 1);
    }
    // a new request is a new nonce; the deal list is read at that moment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce]);

  // Prev / next walk the rail's shown order, not the deal numbers.
  const go = useCallback(
    (dir: -1 | 1) => {
      if (shown === 0) return;
      const next = visible[Math.min(Math.max(pos + dir, 0), shown - 1)];
      if (next != null) setSel(next);
    },
    [visible, pos, shown],
  );

  // ArrowLeft / ArrowRight nav — skipped while typing in a form control.
  useEffect(() => {
    if (total === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        el?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      go(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, total]);

  const deal = deals[sel];

  // Raw deal parallel-indexed with `dealList` — drives the real chart embed.
  const rawDeal = vm.raw.deals?.[sel];

  // Symbol + interval are constant across deals in a run, so we keep ONE
  // chart widget and only swap its per-deal lines/markers/timeframe.
  const intervalResolution = useMemo(
    () => intervalToResolution(vm.raw.interval),
    [vm.raw.interval],
  );

  const chartRef = useRef<TradingViewChartRef>(null);
  // Cancels a deal reframe still waiting on a resolution's bars.
  const reframeAfterLoadRef = useRef<(() => void) | null>(null);

  // Candles for the whole run window (symbol + interval are constant across
  // deals). They let `dealToTradingView` clip each order line at the real price
  // cross — the robust way to know when a resting order actually leaves the
  // book — instead of trusting the backtester's overloaded `filledTime`. Loaded
  // independently (its own `Candles` instance) so it never couples to the live
  // chart datafeed; lines fall back to the filled-order heuristic until ready.
  const sym = rawDeal?.symbol;
  const pricePrecision = sym?.priceAssetPrecision;
  const symKey = sym?.pair && sym.exchange ? `${sym.pair}@${sym.exchange}` : '';
  const [candles, setCandles] = useState<ClipCandle[] | undefined>(undefined);
  useEffect(() => {
    if (!sym?.pair || !sym.exchange || !(vm.to > vm.from)) {
      setCandles(undefined);
      return;
    }
    const instance = new Candles(sym.exchange);
    let cancelled = false;
    void (async () => {
      try {
        const bars = await instance.getCandles({
          symbol: sym.pair,
          interval: vm.raw.interval as ExchangeIntervals,
          period: {
            from: Math.floor(vm.from / 1000),
            to: Math.ceil(vm.to / 1000),
            countBack: 0,
            firstDataRequest: true,
          },
          baseAsset: sym.baseAsset?.name ?? '',
          quoteAsset: sym.quoteAsset?.name ?? '',
        });
        if (!cancelled) setCandles(bars);
      } catch (err) {
        logger.warn('[RedesignDealsTab] candle load for line clipping failed', err);
        if (!cancelled) setCandles(undefined);
      }
    })();
    return () => {
      cancelled = true;
      instance.stop = true;
    };
    // symKey collapses pair+exchange; interval/window complete the cache key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symKey, vm.raw.interval, vm.from, vm.to]);

  // Per-deal chart props. `candles` (when loaded) clip order lines at the real
  // price cross; until then the filled-order heuristic renders.
  const chartProps = useMemo(
    () =>
      rawDeal
        ? dealToTradingView(rawDeal, intervalResolution, vm.to, candles)
        : null,
    [rawDeal, intervalResolution, vm.to, candles],
  );

  // The run's indicators, picked the way the bot chart picks them: only the
  // groups and actions the settings act on, drawn on their own timeframe.
  const settings = vm.raw.settings;
  const indicatorContext = useMemo(
    () => (settings ? chartIndicatorsContextFromSettings(settings) : null),
    [settings],
  );
  const activeIndicators = useMemo(
    () =>
      indicatorContext
        ? selectActiveChartIndicators(settings?.indicators ?? [], {
            ...indicatorContext,
            chartInterval: '',
          })
        : [],
    [settings, indicatorContext],
  );

  // Like the bot chart, open on the indicators' timeframe when the run's own
  // resolution would draw none of them — unless this deal is too far back to
  // be framed there.
  const framedInterval = chartProps?.interval;
  const dealStart = rawDeal?.startTime;
  const chartInterval = useMemo(() => {
    if (!framedInterval || !indicatorContext || !activeIndicators.length) {
      return framedInterval;
    }
    const drawn = convertIndicatorConfigsToChart(activeIndicators, {
      ...indicatorContext,
      chartInterval: framedInterval,
    });
    if (drawn.length) return framedInterval;
    const follow = chartIntervalToFollow([], activeIndicators);
    return follow &&
      dealStart &&
      dealFrameFits(follow, intervalResolution, dealStart)
      ? follow
      : framedInterval;
  }, [
    framedInterval,
    indicatorContext,
    activeIndicators,
    dealStart,
    intervalResolution,
  ]);

  // The resolution the chart shows now: the one it mounted at, until one is
  // picked on the chart. A remount at another resolution drops the pick.
  const [pickedResolution, setPickedResolution] = useState<{
    mountedAt: string;
    resolution: string;
  } | null>(null);
  const shownResolution =
    pickedResolution && pickedResolution.mountedAt === chartInterval
      ? pickedResolution.resolution
      : chartInterval;

  const chartIndicators = useMemo(
    () =>
      indicatorContext && shownResolution
        ? convertIndicatorConfigsToChart(activeIndicators, {
            ...indicatorContext,
            chartInterval: shownResolution,
          })
        : [],
    [activeIndicators, indicatorContext, shownResolution],
  );

  // Extension markers as chart notes. A marker without a price sits on its
  // bar's close (or its deal's entry until the candles are in).
  const barMs = timeIntervalMap[vm.raw.interval as ExchangeIntervals] ?? 60_000;
  const markers = extension?.markers;
  const activeMarkerId = extension?.activeMarkerId ?? null;
  const notes = useMemo(() => {
    if (!markers?.length) return [];
    const out: NonNullable<NonNullable<typeof chartProps>['transactions']> = [];
    for (const m of markers) {
      let price = m.price ?? null;
      if (price == null && candles?.length) {
        const bar = barAt(candles, m.time);
        if (bar) {
          price =
            (bar as ClipCandle & { close?: number }).close ??
            (bar.high + bar.low) / 2;
        }
      }
      if (price == null) {
        const d = m.dealId ? deals.find((x) => x.id === m.dealId) : null;
        price = d?.entry ?? null;
      }
      if (price == null || !Number.isFinite(price)) continue;
      out.push({
        id: `note-${m.id}`,
        side: 'note',
        time: m.time,
        price,
        note: {
          text: m.text,
          color: m.color,
          active: m.id === activeMarkerId,
        },
      });
    }
    return out;
  }, [markers, candles, deals, activeMarkerId]);

  const chartTransactions = useMemo(
    () => [
      ...(showIcons ? (chartProps?.transactions ?? []) : []),
      ...(showMarkers ? notes : []),
    ],
    [showIcons, showMarkers, chartProps?.transactions, notes],
  );

  // On deal switch, frame the existing widget to the new deal's entry→close
  // span (open deals fall back to the run end) so short deals stay readable.
  // A focus request widens the frame to include its time.
  useEffect(() => {
    reframeAfterLoadRef.current?.();
    if (!rawDeal?.startTime) return;
    const t = focusTimeRef.current;
    focusTimeRef.current = null;
    const end = rawDeal.closedTime ?? vm.to;
    chartRef.current?.centerAtTimestampMs(
      t != null ? Math.min(rawDeal.startTime, t) : rawDeal.startTime,
      t != null ? Math.max(end, t) : end,
    );
  }, [rawDeal?.startTime, rawDeal?.closedTime, sel, vm.to, focus?.nonce]);

  // A resolution picked on the chart loads by scrolling to the latest bar.
  // Frame the selected deal again once the new bars are in, unless reaching
  // it at that resolution would load too far back. The chart core cannot
  // defer this itself: `dataReady` still reports the previous resolution's
  // bars as ready when the change fires, so wait for the data-loaded event.
  const onChartIntervalChange = useCallback(
    (resolution: string) => {
      if (chartInterval) {
        setPickedResolution({ mountedAt: chartInterval, resolution });
      }
      reframeAfterLoadRef.current?.();
      const start = rawDeal?.startTime;
      if (!start || !dealFrameFits(resolution, intervalResolution, start)) {
        return;
      }
      const end = rawDeal.closedTime ?? vm.to;
      const widget = chartRef.current?.getCoreRef()?.getWidget() as unknown as {
        activeChart?: () => {
          onDataLoaded?: () => {
            subscribe: (obj: null, cb: () => void) => void;
            unsubscribe: (obj: null, cb: () => void) => void;
          };
        };
      } | null;
      const loaded = widget?.activeChart?.().onDataLoaded?.();
      if (!loaded) return;
      const stop = () => {
        if (reframeAfterLoadRef.current === stop) {
          reframeAfterLoadRef.current = null;
        }
        try {
          loaded.unsubscribe(null, reframe);
        } catch {
          /* the widget is already gone */
        }
      };
      const reframe = () => {
        stop();
        chartRef.current?.centerAtTimestampMs(start, end);
      };
      loaded.subscribe(null, reframe);
      reframeAfterLoadRef.current = stop;
    },
    [
      rawDeal?.startTime,
      rawDeal?.closedTime,
      intervalResolution,
      vm.to,
      chartInterval,
    ],
  );
  useEffect(() => () => reframeAfterLoadRef.current?.(), []);

  // A click on the chart near a marker's bar picks that marker.
  const onMarkerClick = extension?.onMarkerClick;
  const clickState = useRef({ markers, onMarkerClick, barMs, showMarkers });
  clickState.current = { markers, onMarkerClick, barMs, showMarkers };
  const hasMarkerClick = !!onMarkerClick;
  useEffect(() => {
    if (!hasMarkerClick) return;
    let unsub: (() => void) | null = null;
    let tries = 0;
    const timer = window.setInterval(() => {
      const core = chartRef.current?.getCoreRef();
      if (!core?.isReady()) {
        if (++tries > 120) window.clearInterval(timer);
        return;
      }
      window.clearInterval(timer);
      unsub = core.subscribeClick(({ time }) => {
        const st = clickState.current;
        if (time == null || !st.showMarkers || !st.markers?.length) return;
        const ms = time < 1e12 ? time * 1000 : time;
        let best: { id: string; d: number } | null = null;
        for (const m of st.markers) {
          const d = Math.abs(m.time - ms);
          if (d <= st.barMs && (!best || d < best.d)) best = { id: m.id, d };
        }
        if (best) st.onMarkerClick?.(best.id);
      });
    }, 250);
    return () => {
      window.clearInterval(timer);
      // The widget may already be gone (a new result removes it first).
      try {
        unsub?.();
      } catch {
        /* nothing left to unsubscribe from */
      }
    };
  }, [hasMarkerClick, chartInterval]);

  // Empty state — no deals on this result (saved/stripped history) or the
  // selected deal lacks a resolvable symbol/pair.
  if (total === 0 || !deal || !rawDeal || !chartProps || !chartProps.symbol) {
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center">
        <div className="text-center">
          <p className="text-sm font-semibold text-foreground">
            No deal data available
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Per-deal details are only available right after a fresh backtest
            run.
          </p>
        </div>
      </div>
    );
  }

  const atFirst = pos <= 0;
  const atLast = pos < 0 || pos >= shown - 1;
  const pnlTone: DetailRowProps['tone'] =
    deal.out === 'win' ? 'up' : deal.out === 'loss' ? 'down' : 'neutral';

  return (
    <div className="flex flex-col gap-3.5 lg:h-full lg:flex-row">
      {/* ── left rail (full-width above the inspector on mobile) ────────── */}
      <Inset className="flex max-h-56 w-full shrink-0 flex-col overflow-hidden lg:max-h-none lg:w-[296px]">
        <DealRailControls
          total={total}
          shown={shown}
          pairs={pairs}
          outcome={outcome}
          onOutcome={setOutcome}
          sort={sort}
          onSort={setSort}
          filters={filters}
          onFilters={setFilters}
          onExport={exportCsv}
        />
        <div
          ref={railRef}
          className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2"
        >
          {shown === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              No deals match these filters.
            </p>
          )}
          {visible.map((i) => deals[i] as DealVM).map((dd, i) => (
            <RailRow
              key={dd.id || i}
              deal={dd}
              active={visible[i] === sel}
              onSelect={() => setSel(visible[i] as number)}
              badge={extension?.dealBadge?.({
                id: dd.id || null,
                startTime: dd.startTime,
                closeTime: dd.closeTime,
              })}
            />
          ))}
        </div>
      </Inset>

      {/* ── right inspector ─────────────────────────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col gap-3.5">
        {/* deal header */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-base font-extrabold text-foreground">
            Deal {deal.no}
          </span>
          <span
            className={cn(
              'rounded-md px-2 py-0.5 text-xs font-semibold capitalize',
              deal.out === 'win'
                ? 'bg-profit/10 text-profit'
                : deal.out === 'loss'
                  ? 'bg-loss/10 text-loss'
                  : 'bg-muted text-muted-foreground',
            )}
          >
            {deal.status} ·{' '}
            {deal.out === 'win'
              ? 'Profit'
              : deal.out === 'loss'
                ? 'Loss'
                : 'Open'}
          </span>
          <span className="text-sm text-muted-foreground">
            {fmtTime(deal.startTime)} → {fmtTime(deal.closeTime)}
          </span>
          <div className="ml-auto flex items-center gap-3">
            <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox
                checked={showLines}
                onCheckedChange={(v) => setShowLines(v === true)}
              />
              Lines
            </label>
            <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox
                checked={showIcons}
                onCheckedChange={(v) => setShowIcons(v === true)}
              />
              Icons
            </label>
            {!!extension?.markers.length && (
              <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted-foreground">
                <Checkbox
                  checked={showMarkers}
                  onCheckedChange={(v) => setShowMarkers(v === true)}
                />
                {extension.markersLabel}
              </label>
            )}
            <button
              type="button"
              onClick={() => go(-1)}
              disabled={atFirst}
              aria-label="Previous deal"
              className="grid size-[30px] place-items-center rounded-lg bg-muted text-foreground transition-colors hover:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="text-sm tabular-nums text-muted-foreground/70">
              {pos < 0 ? '–' : pos + 1} / {shown}
            </span>
            <button
              type="button"
              onClick={() => go(1)}
              disabled={atLast}
              aria-label="Next deal"
              className="grid size-[30px] place-items-center rounded-lg bg-muted text-foreground transition-colors hover:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>

        {/* price chart — one persistent TradingView widget; deal switches
            only update its lines / markers / timeframe. The symbol is
            constant for the whole run; the interval only changes when a deal
            is too far back to load at the run's resolution, and then the
            widget is recreated framed on that deal — switching resolution in
            place would first load the previous frame at the new one. */}
        <div className="h-[320px] shrink-0 overflow-hidden rounded-xl lg:h-auto lg:min-h-0 lg:flex-1">
          <TradingViewChart
            key={chartInterval}
            ref={chartRef}
            widgetId="backtest-deal-chart"
            symbol={chartProps.symbol}
            availableSymbols={chartProps.availableSymbols}
            interval={chartInterval ?? chartProps.interval}
            initialTimeframe={chartProps.initialTimeframe}
            onIntervalChange={onChartIntervalChange}
            transactions={chartTransactions}
            ordersForDrawing={chartProps.ordersForDrawing}
            indicators={chartIndicators}
            enableAutoSave={false}
            enableLoadLastChart={false}
            enableSeparateDrawingsStorage={false}
            showPastOrders={showLines}
            showTransactions
          />
        </div>

        {/* detail + execution + ladder — stacked on mobile, 3 fixed-height
            columns ≥md (170px; the ladder scrolls internally) so the chart
            above takes the remaining height. */}
        <div
          className={cn(
            'flex flex-none flex-col gap-3.5 md:h-[170px] md:flex-row',
            extension?.renderCard && 'lg:h-[190px]',
          )}
        >
          {/* col 1 — P&L + prices */}
          <Inset className="min-w-0 flex-1 p-3.5">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Deal detail
            </div>
            <DetailRow
              label="P&L"
              value={`${fmtPct(deal.pnlPerc)} · ${fmtUsd(deal.pnlUsd)}`}
              tone={pnlTone}
            />
            <DetailRow
              label="Entry price"
              value={fmtPx(deal.entry, pricePrecision)}
            />
            <DetailRow
              label="Avg price"
              value={fmtPx(deal.avg, pricePrecision)}
            />
            <DetailRow
              label="Close price"
              value={fmtPx(deal.closePrice, pricePrecision)}
            />
          </Inset>

          {/* col 2 — execution facts */}
          <Inset className="min-w-0 flex-1 p-3.5">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Execution
            </div>
            <DetailRow label="Duration" value={fmtDur(deal.durationH)} />
            <DetailRow label="Volume" value={fmtUsd(deal.volume)} />
            <DetailRow
              label="DCA filled"
              value={`${deal.filled} / ${deal.maxDca}`}
            />
          </Inset>

          {/* col 3 — DCA-order ladder */}
          <Inset className="flex min-w-0 flex-[1.6] flex-col overflow-hidden p-3.5">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              DCA ladder
            </div>
            <div className="grid grid-cols-[auto_1fr_1fr_auto] gap-x-3.5 pb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground/70">
              <span>Lvl</span>
              <span>Deviation</span>
              <span className="text-right">Price</span>
              <span className="text-right">Status</span>
            </div>
            <div className="flex max-h-full flex-col overflow-y-auto">
              <LadderRow
                lvl="E"
                dev="—"
                price={fmtPx(deal.entry, pricePrecision)}
                filled
                label="Entry"
              />
              {deal.dcaLevels.map((s) => (
                <LadderRow
                  key={s.idx}
                  lvl={s.idx}
                  dev={'-' + s.dev.toFixed(2) + '%'}
                  price={fmtPx(s.price, pricePrecision)}
                  filled={s.filled}
                />
              ))}
            </div>
          </Inset>

          {/* col 4 — a result source's card for this deal */}
          {extension?.renderCard && (
            <Inset className="flex min-w-0 flex-[1.4] flex-col overflow-hidden p-3.5">
              {extension.renderCard({
                id: deal.id || null,
                startTime: deal.startTime,
                closeTime: deal.closeTime,
              })}
            </Inset>
          )}
        </div>
      </div>
    </div>
  );
}
