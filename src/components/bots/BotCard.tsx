import { cardHoverVariants } from '@/lib/animations/variants';
import { useReportingCurrency } from '@/hooks/useReportingCurrency';
import { BotNameBadges } from '@/lib/extensions/botListExtensions';
import { AXIS_INDEX_KEY, withAxisIndex } from '@/lib/charts/axisIndex';
import { cn } from '@/lib/utils';
import {
  BotTypesEnum,
  /*  DCADealStatusEnum, */
  type AdditionalBotData,
  type Bot,
  type BotStats,
  type ComboBot,
  type DCABot,
} from '@/types';
import { buildBotViewRoute } from '@/utils/bots/navigation';
import { motion } from 'framer-motion';
import { ExternalLink, MoreVertical } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useBotActions } from '../../hooks/useBotActions';
import { botKindFromType, toBotRef } from '@/features/bots/actions/botRef';
import { useLongPressMenu } from '../../hooks/useLongPressMenu';
import { useChartColors } from '../../hooks/useChartColors';
import {
  GridBotChart,
  type GridBotChartBot,
} from './GridBotChart';
import { useBotPositionEntries } from '@/hooks/useSinglePosition';
import { positionUsageRing } from '@/lib/singlePosition/singlePosition';
import logger from '../../lib/loggerInstance';
import { BotActionsModals } from './BotActionsModals';
import { Button } from '../ui/button';
// Use a plain container for the bot card to avoid nested Card components
// Avoid using the shared Card here to prevent nested cards; use a plain div instead
import {
  BotTypeChip,
  ExchangeChip,
  ProfitAndPerc,
  ProfitLossPercChip,
  StatusChip,
  StrategyChip,
  TimeChip,
} from '../ui/chip';
import { DropdownMenu, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { DualArcProgressGauge } from '../ui/DualArcProgressGauge';
import { NoLiveValue } from '../ui/no-live-value';
import CoinPair from '../widgets/shared/CoinPair';
import { useResolvePairAsset } from '@/hooks/useResolvePairAsset';
import { useBotDcaOrderFill } from '@/hooks/useBotDcaOrderFill';
import { splitBankedOpenDealProfit } from '@/types/dcaBot';
import { BotActionsMenuItems } from './BotActionsMenuItems';
/* import { useBotSpecificDeals } from '@/hooks/useBotSpecificDeals'; */

// Common bot interface that covers DCA, Combo, Hedge, etc.
type BotLike = (DCABot | ComboBot | Bot) & AdditionalBotData; /* {
  id: string;
  name: string;
  type: 'signal' | 'grid' | 'dca' | 'combo';
  exchange: string;
  symbol: string;
  profit: number;
  profitUsd: number;
  totalProfitUsd?: number; // Add missing property
  pnlPercent: number;
  totalProfitPercent?: number; // Add missing property
  invested: number;
  investedUsd: number;
  runtime: string;
  status: 'active' | 'paused' | 'stopped' | 'error';
  scanner: string;
  color: string;
  // Additional optional properties used by different bot types
  exchangeUUID?: string;
  pair?: string;
  symbols?: string[];
  coinPair?: string;
  strategy?: string;
  dailyProfit?: number;
  avgDaily?: number;
  avgDailyPerc?: number;
  annualizedReturn?: number;
  usage?: number;
  unrealizedPnl?: number;
  unrealizedPnlUsd?: number;
  unrealizedPnlPercent?: number;
  uPnL?: number;
  openTrades?: number;
  closedTrades?: number;
  value?: number;
  // For usage calculations
  currentCost?: number;
  maxCost?: number;
  currentBaseUsage?: number;
  maxBaseUsage?: number;
  // New gauge fields
  outerGaugePercent?: number;
  innerGaugePercent?: number;
  isLongStrategy?: boolean;
  // Raw data access for chart data
  rawData?: {
    stats?: {
      chart?: Array<{
        equity: number;
        time: number;
      }>;
    };
  };
} */

type BaseBotCardProps = {
  item: BotLike; // Use the specific bot interface
  index: number;
  onClick?: (bot: BotLike) => void;
  isSelected?: boolean;
  // Add original bot data to access baseAsset/quoteAsset
  //originalBotData?: DCABot | undefined;
  privacyMode?: boolean;
  type: BotTypesEnum;
};

type BotCardProps = BaseBotCardProps;

/* interface BotCardComponentProps extends BotCardProps {
  botDeals: DCADeals[];
} */

const BotCardComponent: React.FC</* BotCardComponentProps */ BotCardProps> = ({
  type,
  item: bot,
  onClick,
  isSelected = false,
  index,
  //bot,
  /* botDeals, */
  privacyMode = false,
}) => {
  const colors = useChartColors();
  const { formatUsd } = useReportingCurrency();
  const resolvePairAsset = useResolvePairAsset();
  // DCA ladder position for the Usage ring's label. Grid/hedge cards have no
  // ladder, so the hook is fed an undefined id there and returns undefined.
  const dcaOrderFill = useBotDcaOrderFill(
    type === BotTypesEnum.dca || type === BotTypesEnum.combo
      ? bot.id
      : undefined,
    type === BotTypesEnum.combo ? 'combo' : 'dca'
  );
  // Single-position bots fill entries, not a DCA ladder.
  const positionEntries = useBotPositionEntries(
    type === BotTypesEnum.dca ? bot.id : undefined
  );
  const positionRing = positionEntries
    ? positionUsageRing(positionEntries)
    : undefined;
  // Header pair base/quote — resolve its asset class + venue so tokenized
  // stocks render their real logo (not a letter tile) on the card.
  const headerBaseAsset =
    bot.baseAsset ??
    (Array.isArray(bot.symbol)
      ? bot.symbol[0]?.value?.baseAsset
      : bot.symbol?.baseAsset);
  const headerQuoteAsset =
    bot.quoteAsset ??
    (Array.isArray(bot.symbol)
      ? bot.symbol[0]?.value?.quoteAsset
      : bot.symbol?.quoteAsset);
  const headerStockMeta = resolvePairAsset(
    bot.exchange,
    headerBaseAsset,
    headerQuoteAsset
  );

  const statsChart = useMemo(() => (bot.stats as BotStats)?.chart, [bot.stats]);

  // Process equity data from backend stats, fallback to bot deals if needed
  const equityChartData = useMemo(() => {
    if (Array.isArray(statsChart) && statsChart.length > 0) {
      // Sanitize and sort incoming points: accept number or string timestamps; drop invalid points
      const sanitized = statsChart
        .map((point) => {
          const t =
            typeof point.time === 'number'
              ? point.time
              : Date.parse(String(point.time));
          const timeMs = Number.isFinite(t) ? t : NaN;
          const eqNum = Number(point.equity);
          const equity = Number.isFinite(eqNum) ? eqNum : NaN;
          return { time: timeMs, equity };
        })
        .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.equity))
        .sort((a, b) => (a.time as number) - (b.time as number));

      // `formattedTime` is a day string, so an intraday equity series repeats
      // it — key the axis on the row index instead (see `withAxisIndex`).
      return withAxisIndex(
        sanitized.map((p) => ({
          time: p.time as number,
          equity: p.equity as number,
          formattedTime: new Date(p.time as number).toLocaleDateString(),
        }))
      );
    }

    /*  if (!botDeals || botDeals.length === 0) return [];

    // Filter completed deals with profit data
    const completedDeals = botDeals.filter(
      (deal) =>
        deal.status === DCADealStatusEnum.closed &&
        deal.profit?.totalUsd !== undefined
    );

    if (completedDeals.length === 0) return [];

    // Sort deals by creation time
    const sortedDeals = [...completedDeals].sort(
      (a, b) =>
        new Date(a.createTime).getTime() - new Date(b.createTime).getTime()
    );

    // Calculate running equity (cumulative profit over time)
    let runningTotal = 0;
    const chartData = sortedDeals
      .map((deal) => {
        const dealProfit = deal.profit?.totalUsd ?? 0;
        runningTotal += dealProfit;
        const timestamp = new Date(deal.createTime).getTime();
        if (!Number.isFinite(timestamp)) return null;
        return {
          time: timestamp,
          equity: runningTotal,
          formattedTime: new Date(timestamp).toLocaleDateString(),
        };
      })
      .filter(
        (p): p is { time: number; equity: number; formattedTime: string } =>
          Boolean(p)
      );

    return chartData; */
    return [];
  }, [statsChart /* , botDeals */]);

  // Bot actions: which items the ⋮ menu shows comes from the registry; the
  // runner owns the clone/status/restart/delete flows and their modals.
  const botRef = useMemo(() => toBotRef(bot, botKindFromType(type)), [bot, type]);
  const botActions = useBotActions(botRef);

  // Helper function to format time to show only the biggest unit
  const formatTimeToBiggestUnit = (timeStr: string): string => {
    if (!timeStr) return '0d';

    // Parse different formats like "2d 23h", "45m", "1h 30m", etc.
    const timeRegex = /(\d+)([dhms])/g;
    const matches = [...timeStr.matchAll(timeRegex)];

    if (matches.length === 0) return timeStr;

    // Find the biggest unit (d > h > m > s)
    const unitPriority = { d: 4, h: 3, m: 2, s: 1 };
    let biggestMatch = matches[0];

    for (const match of matches) {
      if (
        unitPriority[match[2] as keyof typeof unitPriority] >
        unitPriority[biggestMatch[2] as keyof typeof unitPriority]
      ) {
        biggestMatch = match;
      }
    }

    return `${biggestMatch[1]}${biggestMatch[2]}`;
  };

  // Mobile: a long press anywhere on the card opens the actions menu
  // directly; a swipe-left reveals the action pill without opening it.
  // On desktop the pill is hover/focus driven via group-hover classes.
  const cardRef = useRef<HTMLDivElement>(null);
  const [actionsRevealed, setActionsRevealed] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const {
    open: actionsMenuOpen,
    setOpen: setActionsMenuOpen,
    shouldSuppressClick,
    suppressClickRef,
    longPressHandlers,
  } = useLongPressMenu({ onLongPress: () => setActionsRevealed(true) });

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    swipeStartRef.current = t ? { x: t.clientX, y: t.clientY } : null;
    longPressHandlers.onTouchStart(e);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    longPressHandlers.onTouchMove(e);
    if (!swipeStartRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - swipeStartRef.current.x;
    const dy = t.clientY - swipeStartRef.current.y;
    if (dx < -30 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      setActionsRevealed(true);
      suppressClickRef.current = true;
    }
  };

  const handleTouchEnd = () => {
    swipeStartRef.current = null;
    longPressHandlers.onTouchEnd();
  };

  useEffect(() => {
    // Keep the pill up while its menu is open, otherwise a tap outside the
    // card collapses it.
    if (!actionsRevealed || actionsMenuOpen) return;
    const handler = (e: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setActionsRevealed(false);
      }
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [actionsRevealed, actionsMenuOpen]);

  const handleClick = () => {
    if (shouldSuppressClick()) return;
    if (onClick) {
      onClick(bot);
    }
  };

  // Combo: grid profit the open deals already banked is Realized, not
  // Unrealized — the same split the bot Overview and the deal cards make.
  const pnlSplit = useMemo(
    () =>
      splitBankedOpenDealProfit(
        type === BotTypesEnum.combo
          ? bot
          : { ...bot, openDealsRealizedUsd: 0, openDealsRealizedPerc: 0 }
      ),
    [bot, type]
  );
  const currentValue = useMemo(
    () =>
      type === BotTypesEnum.grid
        ? +(bot.value || 0)
        : pnlSplit.unrealizedUsd,
    [pnlSplit.unrealizedUsd, bot.value, type]
  );
  const valueChangePercent = useMemo(
    () =>
      type === BotTypesEnum.grid
        ? +(bot.valueChange || 0)
        : pnlSplit.unrealizedPerc,
    [bot.valueChange, pnlSplit.unrealizedPerc, type]
  );
  // True while the value is not live yet: no price for this bot's exchange
  // (no value at all on the cloud, the server's liveStats when self-hosted), or prices still from the
  // persisted previous-session snapshot. See `unPnlPending` in the transforms.
  const valuePending =
    (Boolean(bot.isActive) && bot.loadedPrices === false) ||
    !!bot.unPnlPending;
  // No value only on a bot whose open position has none either; a bot record
  // without the field keeps reading 0.
  const costInUse =
    bot.unPnl === undefined && bot.unPnlPending
      ? bot.currentValue
      : bot.currentValue || 0;
  const avgDaily = useMemo(() => bot.avgDaily || 0, [bot.avgDaily]);
  const avgDailyPerc = useMemo(() => bot.avgDailyPerc || 0, [bot.avgDailyPerc]);
  const annualizedReturn = useMemo(
    () => bot.annualizedReturn || 0,
    [bot.annualizedReturn]
  );
  // What the grid chart reads from a grid bot (the list rows carry the whole
  // bot record).
  const gridChartBot = useMemo<GridBotChartBot | null>(() => {
    if (bot.type !== 'grid') return null;
    const g = bot as Bot & { symbol?: { symbol?: string } | string };
    const pair =
      g.settings?.pair ||
      (typeof g.symbol === 'string' ? g.symbol : g.symbol?.symbol) ||
      '';
    if (!pair || !g.exchange) return null;
    return {
      id: g._id ?? bot.id,
      exchange: g.exchange,
      pair,
      created: g.created,
      status: g.status,
      lastPrice: g.lastPrice,
      settings: g.settings ?? {},
      gridTrailing: g.gridTrailing ?? null,
    };
  }, [bot]);

  const hasEquityData = useMemo(
    () => Boolean(equityChartData && equityChartData.length > 0),
    [equityChartData]
  );

  if (import.meta.env.DEV && hasEquityData && equityChartData) {
    logger.info(
      '[BotCard] Equity chart data (using bot-specific profit data):',
      {
        botId: bot.id,
        chartDataLength: equityChartData.length,
        samplePoint: equityChartData[0] || null,
        lastPoint: equityChartData[equityChartData.length - 1] || null,
        equityRange:
          equityChartData.length > 0
            ? {
                min: Math.min(...equityChartData.map((p) => p.equity)),
                max: Math.max(...equityChartData.map((p) => p.equity)),
              }
            : null,
      }
    );
  }

  return (
    <div
      ref={cardRef}
      className="p-1 w-full sm:max-w-sm max-w-[400px] overflow-visible"
    >
      <motion.div
        layoutId={`bot-card-${bot.id}`}
        initial={{ opacity: 0, y: 30, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 30, scale: 0.95 }}
        transition={{
          duration: 0.4,
          delay: index * 0.05, // Much faster sequential timing
          ease: [0.34, 1.56, 0.64, 1], // Bouncy ease for more dynamic feel
          type: 'spring',
          stiffness: 300,
          damping: 25,
        }}
        whileHover="hover"
        whileTap="tap"
        variants={cardHoverVariants}
        className={`p-0 cursor-pointer bg-transparent border-none rounded-lg group group/card shadow-none transition-colors duration-200 min-h-[120px] touch-manipulation ${
          isSelected ? 'ring-2 ring-primary/20' : 'hover:bg-accent/5'
        }`}
        // allow the card's scale and shadow to overflow, so hover grow shows properly
        style={{ transformOrigin: 'center', overflow: 'visible' }}
        onClick={handleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onContextMenu={longPressHandlers.onContextMenu}
      >
        {/* Inner container — surface contrast (bg-muted vs page bg) does the
            separation; no border per the design system.
            Padding uses --spacing-* tokens so it shrinks in compact mode. */}
        <div
          data-slot="card"
          className="bg-muted rounded-lg p-sm space-y-sm transition-all duration-200"
        >
          {/* Header — name gets full width; chips flow with wrap.
                Floating actions slide in over the right edge on hover (desktop)
                or are always visible on mobile (matches WidgetWrapper pattern).
                No inner padding — outer card already provides spacing-aware padding. */}
          <div className="relative">
            {/* Floating actions pill — slides in from right, covers content
                rather than reserving space. */}
            <div
              className={cn(
                'absolute right-2 top-2 flex items-center gap-1 rounded-md border border-border/60 bg-muted/95 px-1 py-0.5 shadow-sm backdrop-blur-sm transition-all duration-200 ease-out z-10',
                // Mobile: hidden by default; revealed by long-press or swipe-left
                actionsRevealed
                  ? 'opacity-100 translate-x-0 pointer-events-auto'
                  : 'opacity-0 translate-x-3 pointer-events-none',
                // Desktop: hover/focus on the card reveals (overrides mobile state above)
                'sm:opacity-0 sm:translate-x-3 sm:pointer-events-none sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-hover:translate-x-0 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100 sm:group-focus-within:translate-x-0',
                // An open menu pins the pill in place in every breakpoint.
                actionsMenuOpen &&
                  'opacity-100 translate-x-0 pointer-events-auto sm:opacity-100 sm:translate-x-0 sm:pointer-events-auto'
              )}
            >
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  window.open(buildBotViewRoute(type, bot.id), '_blank');
                }}
                aria-label="Open in new tab"
                className="shrink-0 p-1 rounded hover:bg-muted/60"
                title="Open in new tab"
              >
                <ExternalLink className="w-4 h-4 text-muted-foreground" />
              </button>
              <DropdownMenu
                open={actionsMenuOpen}
                onOpenChange={setActionsMenuOpen}
              >
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground hover:bg-muted/60"
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  >
                    <MoreVertical className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <BotActionsMenuItems
                  align="end"
                  className="w-56"
                  actions={botActions}
                  surface="card"
                />
              </DropdownMenu>
            </div>

            {/* Content — no right padding reservation. Floating pill covers
                the right edge on hover, not pushes content. */}
            <div className="space-y-2 min-w-0">
              {/* Row 1: status dot + bot name (full width) */}
              <div className="flex items-center gap-2 min-w-0">
                <StatusChip
                  status={bot.status}
                  botId={bot._id}
                  size="xs"
                  dotOnly
                  className="shrink-0"
                  tooltip={
                    bot.status === 'error' &&
                    typeof bot.statusReason === 'string'
                      ? bot.statusReason
                      : undefined
                  }
                />
                <h3
                  className="text-xl font-bold text-card-foreground truncate flex-1 min-w-0"
                  title={bot.name}
                >
                  {bot.name}
                </h3>
                <BotNameBadges botId={bot.id} botType={type} />
              </div>

              {/* Chip row — flex-wrap so type/direction/pair flow inline when
                  they fit, and wrap to a new line only when they don't. */}
              <div className="flex items-center gap-2 flex-wrap">
                <BotTypeChip
                  botType={type}
                  size="xs"
                  chipStyle="soft"
                  className="shrink-0"
                />
                {bot.settings?.strategy && (
                  <StrategyChip
                    strategy={bot.settings.strategy}
                    size="xs"
                    chipStyle="solid"
                    className="shrink-0"
                  />
                )}
                <CoinPair
                  baseAsset={headerBaseAsset}
                  quoteAsset={headerQuoteAsset}
                  symbols={bot.settings?.pair ? [bot.settings.pair].flat() : []}
                  maxDisplay={1}
                  iconSize="sm"
                  showText={true}
                  layout="horizontal"
                  className="text-sm font-medium text-muted-foreground"
                  assetClass={headerStockMeta.assetClass}
                  exchange={headerStockMeta.exchange}
                  baseName={headerStockMeta.displayName}
                />
              </div>
            </div>
          </div>

          {/* Main Content — no inner padding; outer card handles it. */}
          <div>
            {/* Usage, Value, and Profit Section */}
            {bot.usage !== undefined && (
              <div className="mb-4">
                <div className="flex items-start gap-3 mb-4">
                  {/* Left side - Usage gauge section (smaller).
                      The label under the ring is the DCA ladder — filled /
                      total orders across the bot's open deals, the same
                      quantity the deal card and the deals table print under
                      their Usage rings. It used to repeat `dealsInBot`, which
                      restated the "Deals — Open / Total" stat lower down on
                      this very card and said nothing about usage. */}
                  <div
                    className="shrink-0 w-20"
                    title={
                      positionRing
                        ? positionRing.title
                        : dcaOrderFill
                          ? `${dcaOrderFill.complete} of ${dcaOrderFill.all} DCA orders filled`
                          : undefined
                    }
                  >
                    <div className="text-xs text-muted-foreground mb-2">
                      Usage
                    </div>
                    <DualArcProgressGauge
                      size={70}
                      outerPercentage={
                        positionRing ? positionRing.percent : bot.usageTotal || 0
                      }
                      innerPercentage={0}
                      outerProgressColor={colors.success}
                      innerProgressColor={colors.warning}
                      trailColor="var(--color-border)"
                      centerText={
                        positionRing
                          ? positionRing.centerText
                          : `${(bot.usageTotal || 0).toFixed(0)}%`
                      }
                      label={
                        positionRing
                          ? positionRing.label
                          : dcaOrderFill
                            ? `${dcaOrderFill.complete}/${dcaOrderFill.all}`
                            : ''
                      }
                      animate={true}
                      showInnerGauge={false}
                    />
                  </div>

                  {/* Middle - same figure the table's second money column
                      shows: grid bots put their absolute worth here, every
                      other type puts the open PnL. */}
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-muted-foreground mb-1">
                      {type === BotTypesEnum.grid
                        ? 'Current Value'
                        : 'Unrealized PnL'}
                    </div>
                    <ProfitAndPerc
                      value={currentValue}
                      percentage={valueChangePercent}
                      privacyMode={privacyMode}
                      chipPosition="bottom"
                      size="md"
                      pending={valuePending}
                      noValueWaiting={bot.currentValue === undefined}
                    />
                  </div>

                  {/* Right side - Realized PnL */}
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-muted-foreground mb-1">
                      Realized PnL
                    </div>
                    <ProfitAndPerc
                      value={pnlSplit.realizedUsd}
                      percentage={pnlSplit.realizedPerc}
                      privacyMode={privacyMode}
                      chipPosition="bottom"
                      size="lg"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Grid bots: the pair's candles with the grid's lines. Other
                bots: the equity chart from their profit data. */}
            {bot.type === 'grid' && gridChartBot && (
              <GridBotChart bot={gridChartBot} />
            )}
            {bot.type !== 'grid' && (
              <div className="mb-6 h-16 relative" style={{ minHeight: '64px' }}>
                {hasEquityData ? (
                  <ResponsiveContainer width="100%" height={64}>
                    <AreaChart
                      data={equityChartData}
                      margin={{ top: 2, right: 2, left: 2, bottom: 2 }}
                    >
                      <defs>
                        <linearGradient
                          id={`equityGradient-${bot.id}`}
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="5%"
                            stopColor={colors.success}
                            stopOpacity={0.3}
                          />
                          <stop
                            offset="95%"
                            stopColor={colors.success}
                            stopOpacity={0}
                          />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey={AXIS_INDEX_KEY} hide />
                      <YAxis domain={['auto', 'auto']} hide />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            return (
                              <div className="bg-popover rounded-lg shadow-lg p-2">
                                <p className="text-xs text-muted-foreground">
                                  {
                                    (
                                      payload[0]?.payload as
                                        | { formattedTime?: string }
                                        | undefined
                                    )?.formattedTime
                                  }
                                </p>
                                <p className="text-sm font-semibold">
                                  Bot Equity:{' '}
                                  {formatUsd(Number(payload[0]?.value || 0))}
                                </p>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      {/* Animation stays off: recharts' JavascriptAnimate
                          setStates from unmount cleanup, so a batch of cards
                          unmounting mid-animation crashes with React #185. */}
                      <Area
                        type="monotone"
                        dataKey="equity"
                        stroke={colors.success}
                        strokeWidth={2}
                        fill={`url(#equityGradient-${bot.id})`}
                        name="Bot Equity"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center text-muted-foreground">
                      <div className="w-4 h-4 mx-auto mb-1 opacity-50 bg-muted rounded"></div>
                      <p className="text-xs">No data</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Stats Grid - Consistent with Drawer and Table */}
            <div className="grid grid-cols-2 gap-3 text-sm mb-4">
              {/* Grid bot specific fields */}
              {bot.type === 'grid' ? (
                <>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Budget
                    </div>
                    <div
                      className="text-card-foreground font-semibold text-sm truncate"
                      title={
                        privacyMode ? '***' : formatUsd(bot.budget || 0)
                      }
                    >
                      {privacyMode ? '***' : formatUsd(bot.budget || 0)}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Levels
                    </div>
                    <div className="text-card-foreground font-semibold text-sm truncate">
                      {((bot as Bot).levels?.active?.buy || 0) +
                        ((bot as Bot).levels?.active?.sell || 0)}{' '}
                      /{' '}
                      {((bot as Bot).levels?.all?.buy || 0) +
                        ((bot as Bot).levels?.all?.sell || 0)}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      Active / Total
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Transactions
                    </div>
                    <div className="text-card-foreground font-semibold text-sm truncate">
                      {((bot as Bot).transactionsCount?.buy || 0) +
                        ((bot as Bot).transactionsCount?.sell || 0)}
                    </div>
                    {/* Up = sells filled as the price rose, down = buys
                        filled as it fell. */}
                    <div
                      className="text-muted-foreground text-xs tabular-nums"
                      title={`${(bot as Bot).transactionsCount?.sell || 0} sells (price up) · ${(bot as Bot).transactionsCount?.buy || 0} buys (price down)`}
                    >
                      ↑ {(bot as Bot).transactionsCount?.sell || 0} · ↓{' '}
                      {(bot as Bot).transactionsCount?.buy || 0}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Net PnL
                    </div>
                    <ProfitAndPerc
                      value={+(bot.valueChangeUsd || 0)}
                      percentage={+(bot.valueChange || 0)}
                      privacyMode={privacyMode}
                      chipPosition="bottom"
                      size="xs"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Avg Daily
                    </div>
                    <ProfitAndPerc
                      value={avgDaily}
                      percentage={avgDailyPerc}
                      privacyMode={privacyMode}
                      chipPosition="bottom"
                      size="xs"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Annualized
                    </div>
                    <ProfitLossPercChip value={annualizedReturn} size="xs" />
                    <div className="text-muted-foreground text-xs mt-0.5">
                      Annual Return
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Cost
                    </div>
                    <div
                      className="text-card-foreground font-semibold text-sm truncate"
                      title={
                        privacyMode
                          ? '***'
                          : costInUse === undefined
                            ? undefined
                            : formatUsd(costInUse)
                      }
                    >
                      {privacyMode ? (
                        '***'
                      ) : costInUse === undefined ? (
                        <NoLiveValue waiting />
                      ) : (
                        formatUsd(costInUse)
                      )}
                    </div>
                    {/* A position's max cost is its cost, so "Max" would
                        only repeat the figure above. */}
                    {!positionEntries && (
                      <div className="text-muted-foreground text-xs truncate">
                        {privacyMode
                          ? '***'
                          : `Max: ${formatUsd(bot.maxValue || 0)}`}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Deals
                    </div>
                    <div className="text-card-foreground font-semibold text-sm truncate">
                      {(bot as DCABot)?.dealsInBot?.active || 0} /{' '}
                      {(bot as DCABot)?.dealsInBot?.all || 0}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      Open / Total
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Avg Daily
                    </div>
                    <ProfitAndPerc
                      value={avgDaily}
                      percentage={avgDailyPerc}
                      privacyMode={privacyMode}
                      chipPosition="bottom"
                      size="xs"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground mb-1 text-xs">
                      Annualized
                    </div>
                    <ProfitLossPercChip value={annualizedReturn} size="xs" />
                    <div className="text-muted-foreground text-xs mt-0.5">
                      Annual Return
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Footer with exchange chip and duration chip */}
            <div className="flex items-center justify-between pt-3 border-t border-border/50">
              <ExchangeChip
                exchangeId={bot.exchangeUUID || bot.exchange}
                provider={bot.exchange}
                size="xs"
                chipStyle="ghost"
                layout="stacked"
              />
              <TimeChip
                time={formatTimeToBiggestUnit(bot.workingTime || '0d')}
                size="xs"
                chipStyle="ghost"
              />
            </div>
          </div>
        </div>
      </motion.div>

      {/* Shared status / delete / success modals, driven by useBotActions. */}
      <BotActionsModals {...botActions.modalProps} />
    </div>
  );
};

const BotCardBase: React.FC<BotCardProps> = (props) => (
  <BotCardComponent {...props} />
);

// Memoize BotCard to prevent unnecessary re-renders
export const BotCard = React.memo(BotCardBase, (prevProps, nextProps) => {
  // Early exit if basic properties don't match
  const propsEqual =
    prevProps.item.id === nextProps.item.id &&
    prevProps.isSelected === nextProps.isSelected &&
    prevProps.index === nextProps.index &&
    prevProps.type === nextProps.type &&
    prevProps.privacyMode === nextProps.privacyMode;

  if (!propsEqual) {
    return false;
  }

  // Only update if these critical values actually changed significantly
  // Use loose comparison to ignore minor decimal changes from price feeds
  const statusChanged = prevProps.item.status !== nextProps.item.status;
  const profitChanged =
    Math.abs(
      Number(prevProps.item.totalProfitUsd ?? 0) -
        Number(nextProps.item.totalProfitUsd ?? 0)
    ) > 0.01; // Only if change is > $0.01
  const usageChanged =
    Math.abs(
      Number(prevProps.item.usage ?? 0) - Number(nextProps.item.usage ?? 0)
    ) > 0.5; // Only if change is > 0.5%
  const chartChanged =
    (prevProps.item?.stats as BotStats)?.chart !==
    (nextProps.item?.stats as BotStats)?.chart;
  // VALUE column source. Without these checks the card stays stale when the
  // unrealized P&L recomputes (e.g. once latestPrices populate), even though
  // the freshly-transformed `item` has the correct number — it gets skipped
  // because none of the other gated fields changed.
  const unPnlChanged =
    // No value is not 0.
    (prevProps.item.unPnl === undefined) !==
      (nextProps.item.unPnl === undefined) ||
    Math.abs(
      Number(prevProps.item.unPnl ?? 0) - Number(nextProps.item.unPnl ?? 0)
    ) > 0.01 ||
    // Combo: moves Realized and Unrealized on the card (see pnlSplit).
    Math.abs(
      Number(prevProps.item.openDealsRealizedUsd ?? 0) -
        Number(nextProps.item.openDealsRealizedUsd ?? 0)
    ) > 0.01;
  const valueChanged =
    Math.abs(
      Number(prevProps.item.value ?? 0) - Number(nextProps.item.value ?? 0)
    ) > 0.01;
  const currentValueChanged =
    (prevProps.item.currentValue === undefined) !==
      (nextProps.item.currentValue === undefined) ||
    Math.abs(
      Number(prevProps.item.currentValue ?? 0) -
        Number(nextProps.item.currentValue ?? 0)
    ) > 0.01;

  // Toggling the price-loaded flag drives the "Updating value…" pending tint,
  // so the card has to re-render when it flips.
  const loadedPricesChanged =
    prevProps.item.loadedPrices !== nextProps.item.loadedPrices ||
    prevProps.item.unPnlPending !== nextProps.item.unPnlPending;
  // A grid's range and TP / SL are lines on its chart: redraw on an edit.
  const settingsChanged =
    (prevProps.item as Bot).settings !== (nextProps.item as Bot).settings;

  if (
    settingsChanged ||
    statusChanged ||
    profitChanged ||
    usageChanged ||
    chartChanged ||
    unPnlChanged ||
    valueChanged ||
    currentValueChanged ||
    loadedPricesChanged
  ) {
    return false;
  }

  // Handle deals override
  /* if (prevProps.botDealsOverride || nextProps.botDealsOverride) {
    return prevProps.botDealsOverride === nextProps.botDealsOverride;
  } */

  // Props are effectively the same, skip rerender
  return true;
});
