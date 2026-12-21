import {
  BotOrderSideEnum,
  BotTypesEnum,
  DCAOrderTypeEnum,
  DCADealStatusEnum,
  StrategyEnum,
  type AvgPrice,
  type DCABot,
  type BotVars,
  type DCABotSettings,
  type DCADeals,
  type HedgeBot,
  type HedgeBotSettings,
} from '@/types';
/* import type { DrawerBot } from '@/types/bots/drawer'; */
import { formatOrderForDisplay, useBotOrders } from '@/hooks/useBotOrders';
import { useDealOrders } from '@/hooks/useDealOrders';
import { splitDealOrders } from '@/utils/orders/viewOrder';
import { IS_CLOUD } from '@/config/mode';
import { useDealsWithLivePnl } from '@/hooks/useLiveDealPnl';
import { sumKnown } from '@/utils/bots/hedge/hedgeUnrealized';
import { indicatorStore } from '@/stores/indicatorStore';
import { useIndicatorVarValues } from '@/hooks/bots/global-variables/useIndicatorVarValues';
import { chartIndicatorsContextFromSettings } from '@/utils/indicators/chartIndicatorUtils';
import { useDealStore } from '@/stores/live/dealStore';
import { useDealSmartOrders } from '@/hooks/bots/dca/useDealSmartOrders';
import { useDealHeldOrders } from '@/hooks/bots/dca/useDealHeldOrders';
import {
  dealCompletedOrdersToTransactions,
  dealHeldOrdersToChartLines,
} from '@/utils/bots/dca/deal-chart-orders';
import { useUserFees } from '@/hooks/useUserFeesService';
import { buildDealExitLines } from '@/utils/bots/dca/deal-exit-lines';
import type { ViewOrder } from '@/types/bots';
import type { DrawerBot } from '@/types/bots/drawer';
import { exampleOrdersStore } from '@/utils/bots/dca/example-orders';
import { cn } from '@/lib/utils';
import {
  BotStatsTab,
  type BotStatsTabProps,
} from '@/components/widgets/bots/stats';
import {
  baseRemainderAddFundsIds,
  getOrderTypeLabel,
} from '@/utils/mapOrderName';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  MoreVertical,
  Share2,
  X,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { TradeDetailContent } from '../../components/trades/TradeDetailContent';
import { DealDetailActions } from '@/features/deals/detail/DealDetailActions';
import {
  DealNavArrows,
  DealNavTitle,
} from '@/features/deals/detail/DealNavigator';
import {
  createDealNavList,
  dealPosition,
  pageOfPosition,
  type DealNavList,
} from '@/features/deals/detail/dealNavigation';
import { useDealNavigation } from '@/features/deals/detail/useDealNavigation';
import { useTablePreferencesStore } from '@/stores/tablePreferencesStore';
import { useDealDetailView } from '@/features/deals/detail/useDealDetailView';
import { ShareBotDialog } from '../../features/bots/shared/runtime/dialogs/ShareBotDialog';
import { useBotViewTracking } from '../../hooks/useBotAnalytics';
import { useBotActions } from '../../hooks/useBotActions';
import { useAuthStore } from '../../stores/authStore';
/* import { useCacheKey } from '../../hooks/useCacheKey'; */
/* import { useCacheStatus } from '../../hooks/useCacheStatus'; */
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { toast } from '../../lib/toast';
import type { BotType } from '../../stores/drawerPanelWidthsStore';
import { BotActionsMenuItems } from '../bots/BotActionsMenuItems';
import {
  buildSurfaceItems,
  type BotActionItem,
} from '@/features/bots/actions/botActions';
import {
  botKindFromType,
  toBotRef,
  toHedgeDrawerBotRef,
} from '@/features/bots/actions/botRef';
import { DealEditDrawer } from '../deals/DealEditDrawer';
import { BotActionsModals } from './BotActionsModals';
import { Button } from '../ui/button';
import {
  ResponsiveButtonRow,
  type ResponsiveButtonConfig,
} from '../ui/ResponsiveButtonRow';
import { StatusChip } from '../ui/chip';
import {
  DetailDrawer,
  DetailDrawerBody,
  DetailDrawerContent,
  DetailDrawerHeader,
  DetailDrawerTitle,
  DetailDrawerTrigger,
} from '../ui/detail-drawer';
import { DropdownMenu, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { getBotDrawerTabs } from '@/lib/extensions/botDrawerTabs';
import type { SignalListBot } from '@/types/signalBot';
import { SignalUnreadBadge } from '@/features/bots/bot-types/signal/SignalLastSignal';
import { SignalLegProblemChip } from '@/features/bots/bot-types/signal/SignalStatusBadge';
import { SignalSettingsCard } from '@/features/bots/bot-types/signal/drawer/SignalSettingsCard';
import { signalBotExchange } from '@/features/bots/bot-types/signal/signalBotStatus';
import { useBotHeaderDecoration } from '@/lib/extensions/botFormExtensions';
import DrawerWidgetRenderer from '../widgets/bots/drawer/DrawerWidgetRenderer';
import { DealsLoadingIndicator } from '../widgets/bots/drawer/DealsLoadingIndicator';
import OpenOrdersWidget from '../widgets/shared/OpenOrdersWidget';
import StaleIndicator from '../widgets/shared/StaleIndicator';
import { BotErrorWarningAlert } from './BotErrorWarningAlert';
import { getDrawerWidgetsForBot } from './drawerWidgetConfig';
import { UnfoldingChartPanel } from './panels/contents';
import { buildDealLiquidationContext } from '@/utils/bots/dca/liquidation';
import { TVChartPicker } from '@/components/widgets/shared/TradingViewChart';
import type { TradingViewChartRef } from '@/components/widgets/shared/TradingViewChart/TradingViewChart';
import {
  TradingTerminalUtilsProvider,
  useTradingTerminalUtils,
} from '@/context/TradingTerminalUtilsContext';
import HedgeOverviewPanel from './panels/HedgeOverviewPanel';
import { HedgeSharedSettingsCard } from './panels/HedgeSharedSettingsCard';
import { useHedgeDeals } from '@/hooks/useHedgeDeals';
import type { ComboDeal } from '@/hooks/useComboDeals';
import { dcaDealToOpenTrade } from '@/lib/utils/dcaDealToOpenTrade';
import { comboDealToOpenTrade } from '@/lib/utils/comboDealToOpenTrade';
import type { CompoundBreakdownEntry } from '@/lib/utils/compoundBreakdown';
import type { HedgeUnPnlResult } from '@/utils/bots/hedge/computeHedgeUnPnl';

/**
 * Combined hedge context passed by the hedge list pages. The drawer renders
 * both legs together when this is present (see the `hedge` prop docs).
 */
export interface HedgeDrawerContext {
  longBot: DrawerBot | null;
  shortBot: DrawerBot | null;
  unPnl: HedgeUnPnlResult;
  /** Combined realized profit (USD) across both legs. */
  totalProfitUsd: number;
  /** Whether the legs are combo bots (picks the combo deal query/mapper). */
  isCombo: boolean;
  /** Hedge wrapper id — scopes the combined deals query to this bot. */
  wrapperId: string;
  /**
   * Hedge wrapper status. Bot actions (start/stop, archive, …) act on the
   * wrapper, so they gate on its status rather than the displayed leg's.
   */
  status: string;
  /**
   * Hedge-level shared TP/SL, read off the wrapper (`hedgeBot.sharedSettings`).
   * These live ONLY on the wrapper — they are NOT mirrored into either leg's
   * settings — so the read-only "Hedge" settings tab must read them from here.
   */
  sharedSettings?: HedgeBotSettings;
  /**
   * The hedge bot itself, as the list holds it. Share Configuration copies
   * it — the same JSON the hedge list rows and cards copy.
   */
  wrapper: HedgeBot;
}

export interface TradeDetails {
  id: string;
  type: 'DCA' | 'Combo' | 'Hedge DCA' | 'Hedge Combo' | 'Grid' | 'Terminal' | 'Signal';
  symbol:
    | string
    | {
        symbol: string;
        baseAsset: string;
        quoteAsset: string;
      };
  strategy: string;
  status: string;
  exchange: string;
  exchangeUUID?: string;
  botName?: string | undefined;
  currentBalance: {
    base: number;
    quote: number;
  };
  usage: {
    current: {
      base: number;
      quote: number;
    };
    currentUsd?: number;
    max?: {
      base: number;
      quote: number;
    };
    maxUsd?: number;
  };
  profit?:
    | {
        total: number;
        totalUsd: number;
        pureBase: number;
        pureQuote: number;
      }
    | undefined;
  unrealizedProfit?: number | undefined;
  avgPrice?: number | undefined;
  levels: {
    complete: number;
    all: number;
  };
  created?: number | undefined;
  compoundBreakdown?: CompoundBreakdownEntry[] | undefined;
  botId?: string;
  pair?: string;
  active?: boolean;
}

interface BotDetailsDrawerProps {
  bot: DrawerBot;
  type: BotTypesEnum;
  children: React.ReactNode;
  open?: boolean;
  privacyMode?: boolean;
  onEdit?: (botId: string) => void;
  onClone?: (botId: string) => void;
  onClose?: () => void;
  /**
   * Hedge wrapper id — when the drawer is mounted for a hedge bot the
   * `bot` prop is the leg (since the drawer's queries / widgets are
   * shaped around DCA/Combo bots), but the user-facing "Bot ID" and the
   * Events widget should reference the parent hedge wrapper. Optional
   * everywhere else.
   */
  parentBotId?: string;
  /**
   * Optional UI rendered above the tabs row. Used by hedge lists to
   * inject a Long / Short leg switcher so the same drawer surface can
   * display either leg's data without remounting.
   *
   * @deprecated Superseded by `hedge` (combined view). Kept for any
   * caller still passing a switcher; ignored when `hedge` is set.
   */
  legSwitcher?: React.ReactNode;
  /**
   * Combined hedge context. When supplied the drawer renders BOTH legs
   * together (no leg switcher): Overview shows a combined block + each
   * leg's widgets, Deals/Events/Webhook stack both legs, the chart panel
   * stacks both legs, and only Settings keeps an internal Long/Short
   * toggle. `bot` should be the primary (long) leg for the header chrome.
   */
  hedge?: HedgeDrawerContext;
  /**
   * The same bot as a Signal Bot (main-app spec 347) — with `hedge`, since a
   * Signal Bot is a hedge DCA container. Adds the Signals tab (signal
   * history), shows the Alert message panel in the Webhook tab's place and the
   * Signal settings in the Settings tab's shared slot, and marks a side that
   * is down next to the title.
   */
  signal?: SignalListBot;
  /**
   * Read-only mode — true for share-link visitors and for logged-in
   * users viewing a bot they don't own. Hides edit / start-stop / clone
   * / delete actions. Mirrors main-dash useDCAPage.ts:1031.
   */
  viewOnly?: boolean;
  /**
   * Owner-only id (the bot's userId). When this matches the logged-in
   * user the drawer renders a Share button next to the actions menu.
   */
  ownerUserId?: string;
  /**
   * Stretch the drawer + chart panel to the full viewport width. Used
   * in the share-link view where the drawer is the entire page surface
   * and shouldn't leave empty backdrop space to the left.
   */
  fullWidth?: boolean;
}

// Map DrawerBotType to BotType for storage
const mapDrawerBotTypeToBotType = (type: BotTypesEnum): BotType => {
  const mapping: Record<BotTypesEnum, BotType> = {
    dca: 'dca',
    combo: 'combo',
    grid: 'grid',
    hedgeDca: 'hedge-dca',
    hedgeCombo: 'hedge-combo',
    terminal: 'dca',
  };
  return mapping[type] || 'dca';
};

const statusNew = { status: 'NEW', autoPaginate: true };

/** Stands in for the deal view's row while no deal is open (hooks run anyway). */
const NO_TRADE: TradeDetails = {
  id: '',
  type: 'DCA',
  symbol: '',
  strategy: '',
  status: '',
  exchange: '',
  currentBalance: { base: 0, quote: 0 },
  usage: { current: { base: 0, quote: 0 } },
  levels: { complete: 0, all: 0 },
};
const statusFilled = { status: 'FILLED', autoPaginate: true };
type BuiltInBotTab =
  | 'deals'
  | 'orders'
  | 'performance'
  | 'stats'
  | 'events'
  | 'signals'
  | 'settings'
  | 'webhook';
/** Built-in tabs plus host-registered ones (see botDrawerTabs). */
type BotTab = BuiltInBotTab | (string & {});

// Static class names so Tailwind keeps them.
const TAB_GRID_COLS: Record<number, string> = {
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
  7: 'grid-cols-7',
  8: 'grid-cols-8',
  9: 'grid-cols-9',
};

// Footer priorities: Start/Stop leftmost, Restart in the middle, and Edit —
// the highest — becomes the full-width primary button on the right.
const FOOTER_PRIORITY: Partial<Record<BotActionItem['id'], number>> = {
  start: 1,
  stop: 1,
  restart: 2,
  edit: 3,
};

const drawerFooterButton = (
  item: BotActionItem,
  onClick: () => void
): ResponsiveButtonConfig => {
  const Icon = item.pending ? Loader2 : item.icon;
  const primary = item.id === 'edit';
  const iconClass = cn('w-4 h-4', item.pending && 'animate-spin');
  return {
    id: item.id,
    priority: FOOTER_PRIORITY[item.id] ?? 2,
    fullContent: (
      <Button
        onClick={onClick}
        disabled={item.disabled}
        variant={primary ? 'default' : 'outline'}
        className={cn(
          'flex items-center justify-center gap-xs font-semibold uppercase px-4 py-2',
          primary && 'w-full'
        )}
        aria-label={item.label}
        aria-pressed={item.id === 'stop' ? true : undefined}
        title={item.disabledReason}
      >
        <Icon className={cn(iconClass, 'shrink-0')} />
        <span className="truncate">{item.label}</span>
      </Button>
    ),
    compactContent: (
      <Button
        onClick={onClick}
        size="icon"
        disabled={item.disabled}
        variant={primary ? 'default' : 'outline'}
        aria-label={item.label}
        title={item.disabledReason}
      >
        <Icon className={iconClass} />
        <span className="sr-only">{item.label}</span>
      </Button>
    ),
    menuLabel: item.label,
    menuIcon: item.icon,
    onMenuClick: onClick,
    disabled: item.disabled,
  };
};

const BotDetailsDrawerInner: React.FC<BotDetailsDrawerProps> = React.memo(
  ({
    bot,
    type,
    children,
    open,
    privacyMode: _privacyMode,
    onEdit,
    onClone,
    onClose,
    parentBotId,
    legSwitcher,
    hedge,
    signal,
    viewOnly = false,
    ownerUserId,
    fullWidth = false,
  }) => {
    const privacyMode = useMemo(() => _privacyMode ?? false, [_privacyMode]);
    // Chart-price picking. The provider is mounted by the exported wrapper
    // below so that BOTH panels sit under it: the left panel owns the chart and
    // the right panel hosts the Edit Deal form whose bullseyes drive it. A
    // provider mounted inside either panel alone would leave the other reading
    // a different context and the picker would never fire.
    const chartWidgetRef = useRef<TradingViewChartRef | null>(null);
    const {
      activePickerField,
      handleChartPick,
      onActiveChanged: onPickerActiveChanged,
    } = useTradingTerminalUtils();
    const isHedge = !!hedge;
    const isGrid = useMemo(() => type === BotTypesEnum.grid, [type]);
    // View state: 'bot' or 'trade' or 'edit-deal'
    type ViewMode = 'bot' | 'trade' | 'edit-deal';
    const [viewMode, setViewMode] = useState<ViewMode>('bot');
    const [selectedTrade, setSelectedTrade] = useState<TradeDetails | null>(
      null
    );
    const [editingTrade, setEditingTrade] = useState<DCADeals[] | null>(null);
    const [chartTrade, setChartTrade] = useState<TradeDetails | null>(null);
    // The list the open deal came from, frozen when its details opened. Kept
    // after Back, so the list returns to the same Open/Closed side.
    const [navList, setNavList] = useState<DealNavList<TradeDetails> | null>(
      null
    );
    // Declared with the other view state: `handleEditDeal` (above the old
    // declaration site) points the chart at the edited deal's pair.
    const [dealSymbol, setDealSymbol] = useState<string | null>(null);

    // Hedge bots reuse this drawer with `legSwitcher` swapping the `bot`
    // prop between the long and short leg (different `_id`s). When that
    // happens, the previously-selected trade / chartTrade belong to the
    // outgoing leg — keeping them around hides the new leg's orders
    // because the order list is filtered by `selectedTrade.dealId`,
    // which never matches a deal on the other leg's bot. Reset trade /
    // view state on bot id change so leg switch lands back on the
    // overview of the new leg. The list pages share ONE drawer across bots,
    // so the deal's pair goes too — otherwise the chart stays on the previous
    // bot's pair.
    useEffect(() => {
      setViewMode('bot');
      setSelectedTrade(null);
      setEditingTrade(null);
      setChartTrade(null);
      setNavList(null);
      setDealSymbol(null);
    }, [bot._id]);

    // Get bot type for persistence
    const botType = useMemo(() => mapDrawerBotTypeToBotType(type), [type]);

    // Tab state for bot view - synced with URL parameters via Tabs component

    const [searchParams, setSearchParams] = useSearchParams();

    // Get tab from URL or default to 'deals'
    const tabParam = useMemo(() => searchParams.get('tab'), [searchParams]);
    // Host-registered tabs, appended after the built-in ones.
    const extensionTabs = useMemo(
      () => getBotDrawerTabs({ bot, botType: type, viewOnly, isHedge }),
      [bot, type, viewOnly, isHedge]
    );
    // Host decorations for the title bar (e.g. a bot an extension manages).
    const headerDecoration = useBotHeaderDecoration({
      botId: isHedge ? undefined : bot._id,
      botType: type,
      surface: 'drawer',
    });
    const validTabs: BotTab[] = useMemo(
      () => [
        ...(
          [
            'performance',
            'deals',
            'orders',
            'stats',
            'events',
            'signals',
            'settings',
            'webhook',
          ] as BotTab[]
        )
          // Grid bots have no deals, no webhooks, and the backend produces no
          // `stats` block for them — so those three tabs never apply. The
          // order book is grid-only: other bots show orders per deal.
          .filter((t) =>
            isGrid
              ? t !== 'deals' && t !== 'webhook' && t !== 'stats'
              : t !== 'orders'
          )
          // The signal history is a Signal Bot's only.
          .filter((t) => t !== 'signals' || !!signal),
        ...extensionTabs.map((t) => t.key),
      ],
      [isGrid, extensionTabs, signal]
    );
    const activeTab: BotTab = useMemo(
      () =>
        tabParam && validTabs.includes(tabParam as BotTab)
          ? (tabParam as BotTab)
          : validTabs[0],
      [tabParam, validTabs]
    );
    // The single-bot deals table fills the tab and scrolls itself. Hedge
    // deals render through OpenOrdersWidget, which lays out at its own height.
    const dealsFillHeight = activeTab === 'deals' && !isHedge;
    // The read-only settings form scrolls inside its widget wrapper, so its
    // sticky section nav needs that wrapper to be the bounded scroller. The
    // hedge tab stacks a leg switch and several cards and keeps body scroll.
    const settingsFillHeight = activeTab === 'settings' && !isHedge;

    // Tabs component will handle URL syncing via paramKey="tab"
    const handleTabChange = useCallback((_tab: string) => {
      // No manual URL update needed - Tabs component handles it
    }, []);

    // Runtime error/warning banner (backend `showErrorWarning` flag). For hedge
    // bots, surface if either leg is flagged and clear both legs on dismiss.
    const errorWarning = useMemo<{
      severity: 'error' | 'warning';
      targets: { id: string; type: BotTypesEnum }[];
      pastErrors: boolean;
    } | null>(() => {
      const flags: (DrawerBot['showErrorWarning'] | undefined)[] = [];
      const targets: { id: string; type: BotTypesEnum }[] = [];
      // The flag is sticky until dismissed, but red means a live error: a bot
      // that has left `error` shows a past error as a warning, so the banner
      // never reads red next to a green status dot (spec 396 §4.9).
      const live = (
        flag: DrawerBot['showErrorWarning'] | undefined,
        status: string | undefined
      ) => (flag === 'error' && status !== 'error' ? 'warning' : flag);
      if (isHedge && hedge) {
        const legType = hedge.isCombo ? BotTypesEnum.combo : BotTypesEnum.dca;
        for (const leg of [hedge.longBot, hedge.shortBot]) {
          if (!leg) continue;
          flags.push(live(leg.showErrorWarning, leg.status));
          if (
            leg.showErrorWarning === 'error' ||
            leg.showErrorWarning === 'warning'
          ) {
            targets.push({ id: leg._id, type: legType });
          }
        }
      } else {
        flags.push(live(bot.showErrorWarning, bot.status));
        if (
          bot.showErrorWarning === 'error' ||
          bot.showErrorWarning === 'warning'
        ) {
          targets.push({ id: bot._id, type });
        }
      }
      if (!targets.length) return null;
      const severity = flags.includes('error') ? 'error' : 'warning';
      const raw = isHedge && hedge
        ? [hedge.longBot?.showErrorWarning, hedge.shortBot?.showErrorWarning]
        : [bot.showErrorWarning];
      return {
        severity,
        targets,
        pastErrors: severity === 'warning' && raw.includes('error'),
      };
    }, [isHedge, hedge, bot, type]);

    // Deep-link the alert's "review events" action to the Events tab,
    // pre-filtered to the alert's severity (the events widget consumes
    // `eventsType`). Works from the Events tab too, re-applying the filter.
    const errorWarningSeverity = errorWarning?.severity;
    const errorWarningPastErrors = !!errorWarning?.pastErrors;
    const goToEvents = useCallback(() => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'events');
          if (errorWarningPastErrors) {
            // A past error shown as a warning: list both.
            next.set('eventsType', 'errors,warnings');
          } else {
            next.set(
              'eventsType',
              errorWarningSeverity === 'warning' ? 'warnings' : 'errors'
            );
          }
          return next;
        },
        { replace: false }
      );
    }, [setSearchParams, errorWarningSeverity, errorWarningPastErrors]);

    // Combined hedge deals (both legs of THIS hedge bot). Fetched only while
    // the Deals tab is active, via the dedicated hedge query that keeps its
    // own react-query cache and never clobbers the shared deal store.
    const [hedgeDealsStatus, setHedgeDealsStatus] = useState<'open' | 'closed'>(
      'open'
    );
    // Settings sub-switch — Hedge (shared TP/SL) / Long / Short — mirroring
    // the new hedge bot page's tab layout.
    // A test signal from the Alert message tab refreshes the Signals tab.
    const [signalLogRefresh, setSignalLogRefresh] = useState(0);
    const bumpSignalLog = useCallback(
      () => setSignalLogRefresh((n) => n + 1),
      []
    );
    const [settingsLeg, setSettingsLeg] = useState<'hedge' | 'long' | 'short'>(
      'hedge'
    );
    // Stats sub-switch. The hedge wrapper carries no stats of its own — each
    // leg is a separate DCA/Combo bot with its own block — so the Stats tab
    // must show one leg at a time, fetched with the LEG's type. Mounting it
    // with the drawer's `bot` (the primary leg) under the hedge type showed
    // the long leg's figures labelled as the whole hedge bot.
    const [statsLeg, setStatsLeg] = useState<'long' | 'short'>('long');
    // Fetch ALL the user's hedge deals (the wrapper-id filter isn't reliable
    // server-side) and scope to THIS bot's legs client-side via their ids.
    // Enabled whenever the drawer is a hedge bot (not just on the Deals tab):
    // the Overview's combined unrealized is derived from these deals because
    // the client-side price calc can't value bots on exchanges missing from
    // the price feed (e.g. Kraken futures) — only the server-computed deal
    // unrealized is reliable there.
    const {
      deals: allHedgeDeals,
      isLoading: hedgeDealsLoading,
      isFetching: hedgeDealsFetching,
    } = useHedgeDeals(hedge?.isCombo ?? false, {
      status:
        hedgeDealsStatus === 'closed'
          ? DCADealStatusEnum.closed
          : DCADealStatusEnum.open,
      enabled: isHedge,
      ...(signal ? { signal: true } : {}),
    });
    const hedgeLegIds = useMemo(() => {
      const ids = new Set<string>();
      // Accept either keying: deal.botId may be the leg id or the wrapper id.
      if (hedge?.wrapperId) ids.add(hedge.wrapperId);
      if (hedge?.longBot?._id) ids.add(hedge.longBot._id);
      if (hedge?.shortBot?._id) ids.add(hedge.shortBot._id);
      return ids;
    }, [hedge?.wrapperId, hedge?.longBot?._id, hedge?.shortBot?._id]);
    const hedgeRawDealsStored = useMemo(
      () =>
        allHedgeDeals.filter(
          (d) => !d.botId || hedgeLegIds.size === 0 || hedgeLegIds.has(d.botId)
        ),
      [allHedgeDeals, hedgeLegIds]
    );
    // Live unrealized for the open hedge deals where the price feed carries
    // the pair; elsewhere the server's value, marked pending.
    const hedgeRawDeals = useDealsWithLivePnl(hedgeRawDealsStored, {
      combo: !!hedge?.isCombo,
      enabled: isHedge,
    });
    const hedgeDealsAsOpenTrades = useMemo(() => {
      if (!isHedge) return [];
      // Leg deals keep their leg's plain type for display; `hedge` makes the
      // deal actions treat them as hedge deals.
      return hedge?.isCombo
        ? (hedgeRawDeals as ComboDeal[]).map((d) => ({
            ...comboDealToOpenTrade(d),
            hedge: true,
          }))
        : (hedgeRawDeals as DCADeals[]).map((d) => ({
            ...dcaDealToOpenTrade(d),
            hedge: true,
          }));
    }, [isHedge, hedge?.isCombo, hedgeRawDeals]);

    // Server-accurate combined unrealized for the Overview: sum the open
    // deals' unrealized (the mapper already zeroes inactive deals). Only
    // meaningful while the status toggle is on "open" (its default).
    // Without open deals to sum (still loading, or the toggle is on closed)
    // the cloud leaves it to the legs, which know whether they hold a position.
    const hedgeHasOpenDeals =
      hedgeDealsStatus === 'open' && hedgeDealsAsOpenTrades.length > 0;
    const hedgeUseDeals = !IS_CLOUD || hedgeHasOpenDeals;
    const hedgeCombinedUnrealized = useMemo(
      () =>
        !hedgeUseDeals
          ? undefined
          : hedgeDealsStatus === 'open'
            ? IS_CLOUD
              ? sumKnown(
                  hedgeDealsAsOpenTrades.map((t) =>
                    t.active ? t.unrealizedProfit : 0
                  )
                )
              : hedgeDealsAsOpenTrades.reduce(
                  (sum, t) => sum + (t.unrealizedProfit || 0),
                  0
                )
            : 0,
      [hedgeDealsAsOpenTrades, hedgeDealsStatus, hedgeUseDeals]
    );
    const hedgeCombinedPending = hedgeUseDeals
      ? hedgeDealsStatus === 'open' &&
        hedgeDealsAsOpenTrades.some((t) => t.active && t.unrealizedPending)
      : undefined;

    // Enrich each leg bot with server-accurate cost / value / unrealized
    // derived from its deals. The client price calc reads 0 for bots on
    // exchanges missing from the price feed (e.g. Kraken futures), so the leg
    // summary widgets and the combined block would otherwise show 0 / flicker.
    const enrichLegFromDeals = useCallback(
      (leg: DrawerBot | null): DrawerBot | null => {
        if (!leg) return null;
        if (hedgeDealsStatus !== 'open') return leg;
        const legDeals = hedgeRawDeals.filter((d) => d.botId === leg._id);
        if (legDeals.length === 0) return leg;
        const cost = legDeals.reduce(
          (s, d) => s + (d.usage?.currentUsd ?? d.usage?.current?.quote ?? 0),
          0
        );
        const maxCost = legDeals.reduce(
          (s, d) => s + (d.usage?.maxUsd ?? d.usage?.max?.quote ?? 0),
          0
        );
        const unrealized = sumKnown(
          legDeals.map((d) => {
            const active = ['open', 'start', 'error'].includes(
              String(d.status).toLowerCase()
            );
            if (!active) return 0;
            return (
              (d as { unrealizedUsd?: number }).unrealizedUsd ??
              d.stats?.unrealizedProfit ??
              (IS_CLOUD ? undefined : 0)
            );
          })
        );
        return {
          ...leg,
          currentValue: cost,
          value: cost + (unrealized ?? 0),
          unPnl: unrealized,
          unPnlPerc:
            unrealized === undefined
              ? undefined
              : cost > 0
                ? (unrealized / cost) * 100
                : 0,
          unPnlPending: legDeals.some(
            (d) => (d as { unrealizedPending?: boolean }).unrealizedPending
          ),
          usage: {
            ...leg.usage,
            currentUsd: cost,
            maxUsd:
              maxCost || (leg.usage as { maxUsd?: number } | undefined)?.maxUsd,
          },
        } as DrawerBot;
      },
      [hedgeRawDeals, hedgeDealsStatus]
    );
    const enrichedLongBot = useMemo(
      () => (isHedge ? enrichLegFromDeals(hedge?.longBot ?? null) : null),
      [isHedge, hedge?.longBot, enrichLegFromDeals]
    );
    const enrichedShortBot = useMemo(
      () => (isHedge ? enrichLegFromDeals(hedge?.shortBot ?? null) : null),
      [isHedge, hedge?.shortBot, enrichLegFromDeals]
    );

    // The events widget derives its bot type from `bot.type`; give it the
    // hedge type + wrapper id so it loads the merged hedge event feed.
    const hedgeEventsBot = useMemo(
      () =>
        hedge
          ? ({
              ...bot,
              type: hedge.isCombo
                ? BotTypesEnum.hedgeCombo
                : BotTypesEnum.hedgeDca,
            } as typeof bot)
          : null,
      [hedge, bot]
    );

    // Modal state — the status/delete/success modals are owned by
    // useBotActions now; only the Share dialog stays local to the drawer.
    const [shareDialogOpen, setShareDialogOpen] = useState(false);

    // Owner-only Share entry point. We resolve the owner via the
    // `ownerUserId` prop (which the list page derives from either the
    // list query result or the shared-bot fetch), falling back to the
    // raw `bot.userId` so list-mode flows keep working without the
    // caller having to thread the prop through.
    const currentUserId = useAuthStore((s) => s.user?.id);
    const resolvedOwnerId =
      ownerUserId ?? (bot as DCABot & { userId?: string }).userId ?? null;
    const isOwner =
      !viewOnly && !!currentUserId && resolvedOwnerId === currentUserId;

    // Track bot pageview when drawer opens
    const location = useLocation();
    useBotViewTracking(open ? bot._id : null, location.pathname, {
      bot_status: bot.status,
      exchange: bot.exchange,
      pair: [bot.settings.pair].flat()[0],
      strategy: 'strategy' in bot.settings ? bot.settings.strategy : '',
      is_multi_pair: 'useMulti' in bot.settings ? bot.settings.useMulti : false,
    });

    const drawerWidgets = useMemo(() => getDrawerWidgetsForBot(bot), [bot]);

    /* // Register cache keys and status for this bot's detail drawer so the StaleIndicator can show correct freshness
    const dealsOpenCacheKey = useCacheKey('getBotDeals', {
      id: bot._id,
      status: 'open',
      page: 0,
      pageSize: 50,
    });
    const dealsClosedCacheKey = useCacheKey('getBotDeals', {
      id: bot._id,
      status: 'closed',
      page: 0,
      pageSize: 50,
    });
    const eventsCacheKey = useCacheKey('getBotEvents', {
      botId: bot._id,
      page: 0,
      pageSize: 20,
    });
    const ordersCacheKey = useCacheKey('getBotOrders', {
      id: bot._id,
      status: '',
      page: 0,
      pageSize: 50,
    });
    const transactionsCacheKey = useCacheKey('getBotTransactions', {
      id: bot._id,
      page: 0,
    });
    const dcaBacktestsCacheKey = useCacheKey('getBacktests', {
      pageSize: 10,
      page: 0,
    });
    const comboBacktestsCacheKey = useCacheKey('getComboBacktests', {
      pageSize: 10,
      page: 0,
    });
    const gridBacktestsCacheKey = useCacheKey('getGridBacktests', {
      pageSize: 10,
      page: 0,
    });

    // Also register the list queries for the corresponding bot types so the drawer reflects list freshness
    const comboListCacheKey = useCacheKey('comboBotList', {
      input: {
        all: true,
        status: ['open', 'range', 'monitoring', 'error', 'closed'],
      },
    });
    const gridListCacheKey = useCacheKey('botList', {
      input: { status: ['open', 'range', 'monitoring'] },
    });
    const dcaListCacheKey = useCacheKey('dcaBotList', { input: { all: true } });

    const extraListKeys: unknown[][] = [];
    const extraQueryNames: string[] = [];

    if (type === 'combo') {
      extraListKeys.push(comboListCacheKey);
      extraQueryNames.push('comboBotList');
    } else if (type === 'grid') {
      extraListKeys.push(gridListCacheKey);
      extraQueryNames.push('botList');
    } else if (type === 'dca' || type === 'hedgeDca') {
      extraListKeys.push(dcaListCacheKey);
      extraQueryNames.push('dcaBotList');
    }

    useCacheStatus(
      `bot-details-${bot._id}`,
      [
        ...extraListKeys,
        dealsOpenCacheKey,
        dealsClosedCacheKey,
        eventsCacheKey,
        ordersCacheKey,
        transactionsCacheKey,
        dcaBacktestsCacheKey,
        comboBacktestsCacheKey,
        gridBacktestsCacheKey,
      ],
      [
        ...extraQueryNames,
        'getBotDeals',
        'getBotEvents',
        'getBotOrders',
        'getBotTransactions',
        'getBacktests',
        'getComboBacktests',
        'getGridBacktests',
      ]
    ); */

    // Removed advanced mode preference saving


    const isControlled = typeof open === 'boolean';
    const [internalOpen, setInternalOpen] = useState(false);
    const actualOpen = isControlled ? (open as boolean) : internalOpen;

    // Left attached panel (Unfolding Chart) collapsed state with persistence
    // Store per-botType and fall back to the old global key for migration
    const leftPanelStorageKeyGlobal = `gainium:drawer:leftPanelCollapsed:global`;
    const leftPanelStorageKey = `gainium:drawer:leftPanelCollapsed:${botType}`;
    const [isLeftPanelCollapsed, setIsLeftPanelCollapsed] = useState<boolean>(
      () => {
        try {
          // Prefer per-botType key if present, otherwise fall back to global key
          const per = window.localStorage.getItem(leftPanelStorageKey);
          if (per !== null) return per === '1';
          const global = window.localStorage.getItem(leftPanelStorageKeyGlobal);
          return global === '1';
        } catch {
          return false;
        }
      }
    );

    const setLeftPanelCollapsed = (collapsed: boolean) => {
      setIsLeftPanelCollapsed(collapsed);
      try {
        window.localStorage.setItem(leftPanelStorageKey, collapsed ? '1' : '0');
      } catch {
        // ignore
      }
    };

    const handleDrawerOpenChange = (nextOpen: boolean) => {
      if (!isControlled) {
        setInternalOpen(nextOpen);
      }

      if (!nextOpen) {
        // Reset to bot view and default tab when closing
        setViewMode('bot');
        setSelectedTrade(null);
        setEditingTrade(null);
        setChartTrade(null);
        setNavList(null);

        // Clear tab parameter from URL
        const newParams = new URLSearchParams(searchParams);
        newParams.delete('tab');
        newParams.delete('editDealId');
        newParams.delete('chartDealId');
        newParams.delete('dealId');
        setSearchParams(newParams, { replace: true });

        if (onClose) {
          onClose();
        }
      }
    };

    // Deep-link: capture the `?dealId=` present when the drawer first opened,
    // exactly once. Auto-opening it is a one-shot — once consumed,
    // `autoOpenDealId` goes null so it can't re-fire and hijack Back/Close when
    // the deals list remounts. This ref/flag lives here (BotDetailsDrawer stays
    // mounted across the bot↔trade view toggle), not in the remounting list.
    const initialDeepLinkDealIdRef = useRef<string | null>(
      searchParams.get('dealId')
    );
    const [deepLinkConsumed, setDeepLinkConsumed] = useState(false);
    const autoOpenDealId = deepLinkConsumed
      ? null
      : initialDeepLinkDealIdRef.current;
    const handleAutoOpenHandled = useCallback(() => {
      setDeepLinkConsumed(true);
    }, []);

    const showDealOnChart = useCallback((trade: TradeDetails) => {
      const symbol =
        typeof trade.symbol === 'string' ? trade.symbol : trade.symbol.symbol;
      if (symbol) setDealSymbol(symbol);
    }, []);

    // Handler for when a trade is clicked in the deals table
    const handleTradeSelect = useCallback(
      (trade: TradeDetails, list?: DealNavList<TradeDetails>) => {
        setSelectedTrade(trade);
        setViewMode('trade');
        setChartTrade(null);
        setNavList(list ?? null);
        showDealOnChart(trade);
        // Reflect the open deal in the URL so it's deep-linkable / shareable.
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set('tab', 'deals');
            next.set('dealId', trade.id);
            return next;
          },
          { replace: true }
        );
      },
      [setSearchParams, showDealOnChart]
    );
    // Step to another deal of the same list; the details stay open.
    const handleTradeNavigate = useCallback(
      (listed: TradeDetails) => {
        // A hedge deal is not in the live store: show its current row, not
        // the one frozen with the list.
        const current = hedgeDealsAsOpenTrades.find((t) => t.id === listed.id);
        const trade =
          (current as unknown as TradeDetails | undefined) ?? listed;
        setSelectedTrade(trade);
        showDealOnChart(trade);
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set('dealId', trade.id);
            return next;
          },
          { replace: true }
        );
      },
      [setSearchParams, showDealOnChart, hedgeDealsAsOpenTrades]
    );
    // Hedge lists only: an open deal the settled open list no longer has.
    const hasHedgeDealEnded = useCallback(
      (deal: TradeDetails) =>
        isHedge &&
        hedgeDealsStatus === 'open' &&
        !hedgeDealsLoading &&
        !hedgeDealsFetching &&
        !hedgeDealsAsOpenTrades.some((t) => t.id === deal.id && t.active),
      [
        isHedge,
        hedgeDealsStatus,
        hedgeDealsLoading,
        hedgeDealsFetching,
        hedgeDealsAsOpenTrades,
      ]
    );

    // Handler to go back to bot view. Memoized so realtime socket updates
    // (which re-render this drawer via the deal/order stores) don't hand a
    // fresh `onClose` identity to child drawers on every notification.
    // The deal last viewed stays selected, on the page of the list it is on.
    const lastViewedRef = useRef({ selectedTrade, navList });
    lastViewedRef.current = { selectedTrade, navList };
    const handleBackToBot = useCallback(() => {
      const { selectedTrade: viewed, navList: list } = lastViewedRef.current;
      if (viewed && list?.tableId) {
        const prefs = useTablePreferencesStore.getState();
        const pageSize =
          list.paging?.pageSize ??
          prefs.getPreferences(list.tableId)?.pagination?.pageSize ??
          10;
        const position = dealPosition(list, viewed.id);
        if (position > 0) {
          prefs.setPagination(list.tableId, {
            pageSize,
            pageIndex: pageOfPosition(position, pageSize),
          });
        }
      }
      setViewMode('bot');
      setSelectedTrade(null);
      setEditingTrade(null);
      setChartTrade(viewed);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('dealId');
          return next;
        },
        { replace: true }
      );
    }, [setSearchParams]);

    // Handler for when edit deal is clicked in the deals table
    const handleEditDeal = useCallback((deal: DCADeals[]) => {
      setEditingTrade(deal);
      setViewMode('edit-deal');
      // Keep the chart annotated with the deal being edited, and point it at
      // that deal's pair. This used to clear `chartTrade`, which made
      // `chartDealId` empty — so the effect below wiped `exampleOrdersStore`
      // and the Edit Deal view sat next to a bare chart: no entry, no TP/SL,
      // nothing to drag. A mass edit has no single deal to plot, so it still
      // clears.
      if (deal.length === 1 && deal[0]) {
        setChartTrade({ id: deal[0]._id } as TradeDetails);
        const symbol = deal[0].symbol?.symbol;
        if (symbol) {
          setDealSymbol(symbol);
        }
      } else {
        setChartTrade(null);
      }
    }, []);

    // Bot actions. For hedge bots the drawer renders a LEG (`bot`), but every
    // action — start/stop, clone, archive, star, delete — must target the
    // hedge wrapper: its id (`parentBotId`), its status and the hedge type.
    const actionBotRef = useMemo(
      () =>
        hedge && (type === BotTypesEnum.hedgeDca || type === BotTypesEnum.hedgeCombo)
          ? toHedgeDrawerBotRef({
              kind: type,
              wrapperId: parentBotId ?? hedge.wrapperId,
              wrapperStatus: hedge.status,
              name: bot.settings.name,
              legs: [hedge.longBot, hedge.shortBot].filter(Boolean),
              wrapper: hedge.wrapper,
            })
          : toBotRef(bot, botKindFromType(type), {
              ...(parentBotId ? { id: parentBotId } : {}),
            }),
      [hedge, type, parentBotId, bot]
    );
    const actionBotId = actionBotRef.id;
    const actionHandlers = useMemo(
      () => ({
        ...(onEdit ? { edit: () => onEdit(actionBotId) } : {}),
        ...(onClone ? { clone: () => onClone(actionBotId) } : {}),
      }),
      [onEdit, onClone, actionBotId]
    );
    const botActions = useBotActions(actionBotRef, {
      viewOnly,
      handlers: actionHandlers,
      // A deleted bot must not stay on screen: close the drawer (back to the
      // list) once the delete is confirmed. Every bot type, not only Signal.
      onDeleted: () => handleDrawerOpenChange(false),
    });

    const handleDrawerClose = () => {
      handleDrawerOpenChange(false);
    };

    const isMobile = useMediaQuery('(max-width: 767px)');
    const dealWidget = useMemo(
      () => drawerWidgets.filter((w) => w.type === 'drawer-deals-table'),
      [drawerWidgets]
    );
    const {
      orders: pendingBotOrders,
      isLoading: pendingOrdersLoading,
      hasValidResponse: hasPendingResponse,
    } = useBotOrders(bot._id, type, statusNew);

    const {
      orders: completedBotOrders,
      isLoading: completedOrdersLoading,
      hasValidResponse: hasCompletedResponse,
    } = useBotOrders(bot._id, type, statusFilled);

    // For hedge bots the drawer is mounted with `bot` = the primary leg
    // (HedgeCombo/DcaBots pass `drawerPrimaryBot = longBot ?? shortBot`), so
    // the `useBotOrders(bot._id)` calls above only ever fetch ONE leg's
    // orders. The other leg's deals then render an empty order timeline even
    // though their orders exist on the exchange (forum bug #4864 — short deal
    // had no orders shown). Fetch the other leg's orders too and merge them
    // into the pool below; orders stay filtered by dealId downstream, so each
    // deal still only shows its own orders. Empty id = disabled query.
    const otherLegId = useMemo(() => {
      if (!isHedge) return '';
      const longId = hedge?.longBot?._id;
      const shortId = hedge?.shortBot?._id;
      if (bot._id === longId) return shortId ?? '';
      if (bot._id === shortId) return longId ?? '';
      return shortId ?? longId ?? '';
    }, [isHedge, bot._id, hedge?.longBot?._id, hedge?.shortBot?._id]);

    const {
      orders: pendingOtherLegOrders,
      hasValidResponse: hasPendingOtherResponse,
    } = useBotOrders(otherLegId, type, statusNew);

    const {
      orders: completedOtherLegOrders,
      hasValidResponse: hasCompletedOtherResponse,
    } = useBotOrders(otherLegId, type, statusFilled);

    const transformOrders = useMemo(() => {
      return (backendOrders: typeof pendingBotOrders): ViewOrder[] => {
        const baseRemainderIds = baseRemainderAddFundsIds(backendOrders);
        return backendOrders.map((order) => {
          const formatted = formatOrderForDisplay(order);

          const executedQty = parseFloat(order.executedQty);
          const origQty = parseFloat(order.origQty);
          const executedPrice =
            executedQty > 0
              ? formatted.price * (executedQty / origQty)
              : formatted.price;

          // Determine the proper order type label (with DCA/add funds/reduce funds annotations)
          const orderTypeLabel = getOrderTypeLabel(
            order.typeOrder || 'regular',
            order.sl || false,
            order.clientOrderId,
            order.reduceFundsId,
            true, // Real orders
            !!order.addFundsId && baseRemainderIds.has(order.addFundsId)
          );

          return {
            id: formatted.id,
            dealId: formatted.dealId,
            type: formatted.side, // Now correctly maps to 'buy' | 'sell'
            status: formatted.status,
            symbol: formatted.symbol,
            baseAsset: formatted.baseAsset,
            quoteAsset: formatted.quoteAsset,
            amount: formatted.quantity,
            price: formatted.price,
            filled: formatted.executedQuantity,
            remaining: formatted.quantity - formatted.executedQuantity,
            total: formatted.price * formatted.quantity,
            createTime: new Date(formatted.time).toISOString(),
            ...(formatted.updateTime && {
              updateTime: new Date(formatted.updateTime).toISOString(),
            }),
            side: formatted.side, // 'buy' | 'sell'
            exchange: formatted.exchange || bot.exchange || 'Unknown',
            executedQuantity: formatted.executedQuantity,
            executedPrice: executedPrice,
            orderType: orderTypeLabel, // Use the full label with DCA/add funds/reduce funds annotations
            origQty: order.origQty,
            typeOrder: order.typeOrder,
            sl: order.sl,
            clientOrderId: order.clientOrderId,
            reduceFundsId: order.reduceFundsId,
            addFundsId: order.addFundsId,
            // The moment the order EXECUTED — what the chart plots its
            // buy/sell markers on. Placement time is wrong for a limit that
            // rested before filling, and `updateTime` is wrong for a partial
            // fill whose remainder was cancelled later; see
            // `getOrderExecutionTime`.
            time: formatted.executionTime,
            executedQty: order.executedQty,
            slippageBps: order.slippageBps,
            slippageQuote: order.slippageQuote,
            slippageSource: order.slippageSource,
            feeQuote: order.feeQuote,
            feeEstimated: order.feeEstimated,
            feeConverted: order.feeConverted,
          };
        });
      };
    }, [bot.exchange]);

    // Get pending and completed orders for this deal. For hedge bots we merge
    // the other leg's orders so short-leg deals show their timeline too (#4864).
    const pendingOrders = useMemo(() => {
      const own = hasPendingResponse ? transformOrders(pendingBotOrders) : [];
      const other = hasPendingOtherResponse
        ? transformOrders(pendingOtherLegOrders)
        : [];
      return other.length ? [...own, ...other] : own;
    }, [
      hasPendingResponse,
      pendingBotOrders,
      hasPendingOtherResponse,
      pendingOtherLegOrders,
      transformOrders,
    ]);

    const completedOrders = useMemo(() => {
      const own = hasCompletedResponse
        ? transformOrders(completedBotOrders)
        : [];
      const other = hasCompletedOtherResponse
        ? transformOrders(completedOtherLegOrders)
        : [];
      return other.length ? [...own, ...other] : own;
    }, [
      hasCompletedResponse,
      completedBotOrders,
      hasCompletedOtherResponse,
      completedOtherLegOrders,
      transformOrders,
    ]);

    const isLoadingOrders = useMemo(
      () => pendingOrdersLoading || completedOrdersLoading,
      [pendingOrdersLoading, completedOrdersLoading]
    );

    // Raw deal carries pendingAddFunds/pendingReduceFunds so DealOrdersSection
    // can route a manual add/reduce-funds cancel through the correct mutation.
    const rawDeal = useDealStore((s) =>
      selectedTrade?.id ? (s.deals[bot._id]?.[selectedTrade.id] ?? null) : null
    );

    // The deal view shared with the standalone deal drawer: figures from the
    // live deal, the action bar with inline forms, and the chart price picker.
    const dealView = useDealDetailView({
      trade: selectedTrade ?? NO_TRADE,
      rawDeal: rawDeal as DCADeals | null,
      onEdit: rawDeal
        ? () => handleEditDeal([rawDeal as DCADeals])
        : undefined,
    });
    const dealNav = useDealNavigation<TradeDetails>({
      list: navList,
      onListChange: setNavList,
      currentId:
        actualOpen && viewMode === 'trade' ? (selectedTrade?.id ?? '') : '',
      blocked: !!dealView.openActionId,
      hasEnded: hasHedgeDealEnded,
      onGoTo: handleTradeNavigate,
    });
    // Leaving the Deals tab forgets the list Back would return to.
    useEffect(() => {
      if (activeTab !== 'deals') setNavList(null);
    }, [activeTab]);
    // The chart panel below is memoized; it takes only the picker's own
    // (stable) values, not the whole view, which is new on every render.
    const {
      lines: dealDraftLines,
      isActive: dealPickerActive,
      onPick: onDealPricePick,
    } = dealView.picker;

    // The open deal's own orders. The bot-level pool above stops at its 2×500
    // newest orders, so on a busy bot an older deal's base order and early DCA
    // levels are not in it. `useDealOrders` fetches the whole deal and merges it
    // into the order store, so socket fills keep arriving. A hedge deal belongs
    // to its leg's bot, hence `selectedTrade.botId`.
    const selectedDealId = !isGrid && selectedTrade ? selectedTrade.id : '';
    const {
      orders: selectedDealRawOrders,
      isLoading: dealOrdersLoading,
    } = useDealOrders(
      selectedDealId ? (selectedTrade?.botId ?? bot._id) : '',
      selectedDealId,
      type === BotTypesEnum.combo || type === BotTypesEnum.hedgeCombo
        ? BotTypesEnum.combo
        : BotTypesEnum.dca
    );
    const selectedDealOrders = useMemo(
      () =>
        selectedDealId
          ? splitDealOrders(selectedDealRawOrders, bot.exchange, rawDeal)
          : { pendingOrders, completedOrders },
      [
        selectedDealId,
        selectedDealRawOrders,
        bot.exchange,
        rawDeal,
        pendingOrders,
        completedOrders,
      ]
    );
    const selectedDealOrdersLoading = selectedDealId
      ? dealOrdersLoading
      : isLoadingOrders;

    // Auto-select the most recent deal so TP/SL lines show on chart immediately
    const hasAutoSelectedDeal = useRef(false);
    // Re-arm for the next bot before the effect below runs, so switching bots
    // with the drawer open plots the new bot's latest deal too.
    useEffect(() => {
      hasAutoSelectedDeal.current = false;
    }, [bot._id]);
    useEffect(() => {
      if (hasAutoSelectedDeal.current || isGrid || isLoadingOrders) {
        return;
      }
      // Need at least some orders to find a deal
      const allOrders = [...pendingOrders, ...completedOrders];
      if (allOrders.length === 0) return;
      // Don't auto-select if a URL-based selection is pending
      if (searchParams.get('chartDealId') || searchParams.get('editDealId')) {
        return;
      }
      // Find the deal with the most recent order
      const dealMap = new Map<
        string,
        { id: string; symbol: string; time: number }
      >();
      for (const o of allOrders) {
        if (!o.dealId) continue;
        const existing = dealMap.get(o.dealId);
        if (
          !existing ||
          (o.time && (!existing.time || o.time > existing.time))
        ) {
          dealMap.set(o.dealId, {
            id: o.dealId,
            symbol: o.symbol,
            time: o.time,
          });
        }
      }
      if (dealMap.size === 0) return;

      // Pick the deal with the most recent order time
      let mostRecent: { id: string; symbol: string; time: number } | null =
        null;
      for (const entry of dealMap.values()) {
        if (!mostRecent || entry.time > mostRecent.time) {
          mostRecent = entry;
        }
      }
      if (!mostRecent) return;

      hasAutoSelectedDeal.current = true;
      // Set the chart trade with minimal info (only id is used for order filtering)
      setChartTrade({ id: mostRecent.id } as TradeDetails);
      setDealSymbol(mostRecent.symbol);
    }, [isGrid, isLoadingOrders, pendingOrders, completedOrders, searchParams]);

    // Reset auto-select flag when drawer closes
    useEffect(() => {
      if (!actualOpen) {
        hasAutoSelectedDeal.current = false;
      }
    }, [actualOpen]);

    // Clicking a deal in the deals list plots its entry/exit on the attached
    // chart panel. That panel only exists on md+ and when it isn't collapsed —
    // without it the click would be invisible, so fall back to opening the
    // deal details view there.
    const onTradeChartSelect = useCallback(
      (trade: TradeDetails, list?: DealNavList<TradeDetails>) => {
        if (isMobile || isLeftPanelCollapsed) {
          handleTradeSelect(trade, list);
          return;
        }
        setChartTrade(trade);
      },
      [isMobile, isLeftPanelCollapsed, handleTradeSelect]
    );

    // Clicking a pair chip in the drawer switches the chart to that pair.
    // Clear any selected deal first so the chart shows the plain pair rather
    // than stale deal-scoped order markers from a different symbol.
    const handleDrawerPairSelect = useCallback((symbol: string) => {
      if (!symbol) {
        return;
      }
      setChartTrade(null);
      setDealSymbol(symbol);
    }, []);
    const dealWidgetWithProps = useMemo(() => {
      if (dealWidget.length === 0) return dealWidget;
      return dealWidget.map((widget) => ({
        ...widget,
        props: {
          ...widget.props,
          symbol: dealSymbol,
          setSymbol: setDealSymbol,
          completedOrders,
          pendingOrders,
          pendingOrdersReady: hasPendingResponse && !pendingOrdersLoading,
          onTradeChartSelect,
          onEditDeal: handleEditDeal,
          externalSelectedDealId: chartTrade?.id ?? null,
          ...(navList?.tab
            ? { initialTab: navList.tab, revealSelected: true }
            : {}),
          autoOpenDealId,
          onAutoOpenHandled: handleAutoOpenHandled,
        },
      }));
    }, [
      dealSymbol,
      dealWidget,
      setDealSymbol,
      completedOrders,
      pendingOrders,
      hasPendingResponse,
      pendingOrdersLoading,
      onTradeChartSelect,
      handleEditDeal,
      chartTrade?.id,
      navList?.tab,
      autoOpenDealId,
      handleAutoOpenHandled,
    ]);

    // The deal the CHART is annotated with — `chartTrade` when the user picked
    // one, otherwise the auto-selected deal.
    const chartDealId = chartTrade?.id ?? selectedTrade?.id ?? '';

    // Raw deal (not the lossy TradeDetails): the projection below measures from
    // `lastPrice` / `levels`, which only the store copy keeps socket-fresh.
    const { getCachedFee } = useUserFees();
    const chartRawDeal = useDealStore((s) =>
      chartDealId ? (s.deals[bot._id]?.[chartDealId] ?? null) : null
    );

    // Position + leverage behind the estimated liquidation line on the chart —
    // shown while viewing a deal and while editing it (the Edit Deal form
    // shares this chart). Null for spot, leverage <= 1, or no open position.
    const chartLiquidationContext = useMemo(
      () => buildDealLiquidationContext(bot.settings, chartRawDeal),
      [bot.settings, chartRawDeal]
    );

    // Orders the exchange refuses this far from the price, drawn grey where
    // they will rest once the price is near.
    const chartHeldOrders = useDealHeldOrders({
      botId: chartTrade?.botId ?? selectedTrade?.botId ?? bot._id,
      dealId: isGrid ? '' : chartDealId,
      isCombo: type === BotTypesEnum.combo || type === BotTypesEnum.hedgeCombo,
      liveHeld: chartRawDeal?.heldOrders,
      enabled: !isGrid && chartRawDeal?.status === 'open',
    });

    const chartDealOrders = useMemo(() => {
      if (isGrid || !chartDealId) {
        return { pending: [] as typeof pendingOrders, completed: [] as typeof completedOrders };
      }
      return {
        pending: pendingOrders.filter((o) => o.dealId === chartDealId),
        completed: completedOrders.filter((o) => o.dealId === chartDealId),
      };
    }, [isGrid, chartDealId, pendingOrders, completedOrders]);

    // Projected levels the bot has not placed yet. Indicator-condition DCA rests
    // NOTHING on the exchange, so without this the chart shows no forward
    // levels at all for those bots — only the base order and TP/SL. This is the
    // same projection the trade drawer and the bot form chart already run.
    const { smartChartOrders: dealProjectedOrders } = useDealSmartOrders({
      bot: {
        settings: bot.settings as DCABotSettings | undefined,
        exchangeUUID: bot.exchangeUUID ?? chartRawDeal?.exchangeUUID,
        vars: (bot as { vars?: BotVars | null }).vars,
      },
      deal: chartRawDeal,
      pendingOrders: chartDealOrders.pending,
      completedOrders: chartDealOrders.completed,
      isCombo: type === BotTypesEnum.combo,
      enabled: !isGrid && Boolean(chartDealId),
    });

    // Fee for the deal's pair — the engine adds 2x taker to every TP/SL/trailing
    // threshold, so the drawn lines only match the engine's if we do too.
    const chartDealFee = getCachedFee(
      bot?.exchangeUUID ?? chartRawDeal?.exchangeUUID ?? '',
      chartRawDeal?.symbol?.symbol ?? ''
    );
    const chartDealTakerFee = chartDealFee?.taker ?? 0;
    const chartDealMakerFee = chartDealFee?.maker ?? 0;

    // Exits the engine manages itself (trailing TP/SL, move SL, an unrested
    // stop loss) never appear as exchange orders, so without these the chart
    // shows a trailing deal with nothing but its breakeven line.
    const dealExitLines = useMemo(
      () =>
        isGrid
          ? []
          : buildDealExitLines(
              chartRawDeal,
              bot?.settings as DCABotSettings | undefined,
              chartDealTakerFee,
              chartDealOrders.pending.map((o) => +o.price),
              {
                isCombo: type === BotTypesEnum.combo,
                makerFee: chartDealMakerFee,
              }
            ),
      [isGrid, chartRawDeal, bot?.settings, chartDealTakerFee, chartDealMakerFee, chartDealOrders.pending, type]
    );

    const chartOrders = useMemo(
      () => [
        ...[...pendingOrders]
          .filter((o) => {
            // Grid bots don't have deals — show all orders on the chart
            if (isGrid) return true;
            return o.dealId === chartDealId;
          })
          .map((o) => ({
            qty: +o.origQty,
            price: +o.price,
            side:
              o.side === 'buy' ? BotOrderSideEnum.buy : BotOrderSideEnum.sell,
            id: o.id,
            type: o.typeOrder as DCAOrderTypeEnum,
            pair: o.symbol,
            strategy: StrategyEnum.long,
            label: isGrid
              ? o.side === 'buy'
                ? 'Grid Buy'
                : 'Grid Sell'
              : getOrderTypeLabel(
                  o.typeOrder ?? 'regular',
                  !!o.sl,
                  o.clientOrderId,
                  o.reduceFundsId,
                  false
                ), // false = not real order for display
          })),
        ...dealHeldOrdersToChartLines(
          isGrid || chartRawDeal?.status !== 'open' ? null : chartHeldOrders,
          chartDealOrders.pending,
          StrategyEnum.long,
          chartRawDeal?.symbol?.symbol ?? ''
        ),
        ...dealProjectedOrders,
        ...dealExitLines,
      ],
      [
        pendingOrders,
        chartDealId,
        isGrid,
        dealProjectedOrders,
        dealExitLines,
        chartHeldOrders,
        chartDealOrders.pending,
        chartRawDeal?.status,
        chartRawDeal?.symbol?.symbol,
      ]
    );

    const chartTransactions = useMemo(
      () =>
        dealCompletedOrdersToTransactions(
          completedOrders.filter((o) => {
            // Grid bots don't have deals — show all transactions on the chart
            if (isGrid) return true;
            return o.dealId === chartDealId;
          })
        ),
      [completedOrders, chartDealId, isGrid]
    );

    // Breakeven line for the selected deal. Grid bots use their own
    // avg-price overlay through `gridPageContext`, so we leave them
    // alone here.
    const chartAvgPrices = useMemo<AvgPrice[]>(() => {
      if (isGrid) return [];
      const target = chartTrade ?? selectedTrade;
      // `chartTrade` is often a bare `{ id }` stub (auto-select, and the
      // edit-deal handler), so read the breakeven off the store copy first and
      // fall back to the TradeDetails only when there is no store entry.
      const avgPrice = chartRawDeal?.avgPrice ?? target?.avgPrice;
      if (!avgPrice || avgPrice <= 0) return [];
      const rawSymbol = chartRawDeal?.symbol?.symbol ?? target?.symbol;
      const symbol =
        typeof rawSymbol === 'string' ? rawSymbol : rawSymbol?.symbol;
      if (!symbol) return [];
      return [
        {
          price: avgPrice,
          label: 'Breakeven',
          symbol,
        },
      ];
    }, [isGrid, chartTrade, selectedTrade, chartRawDeal]);

    // The Edit Deal form only takes over the chart's order lines when it is
    // actually feeding them — which needs the chart panel to be there. With the
    // left panel collapsed there is no chart, `chartSync` is off, and the form
    // pushes nothing; suppressing our own write in that case would leave the
    // lines frozen. One flag drives both sides so they cannot disagree.
    const dealEditFeedsChart =
      viewMode === 'edit-deal' && !isLeftPanelCollapsed;

    // Spec 408 §4.1: a base order trailing before its deal exists. With no
    // deal open the bot chart is otherwise empty, so draw the price that
    // starts the deal, for the pair the chart shows.
    const botTrailEntries = 'trailEntries' in bot ? bot.trailEntries : null;
    const botChartPair =
      (bot as { pair?: string }).pair || [bot.settings.pair].flat()[0] || '';
    const botIsShort =
      'strategy' in bot.settings &&
      bot.settings.strategy === StrategyEnum.short;
    const trailEntryLines = useMemo(
      () =>
        (botTrailEntries ?? [])
          .filter((e) => e.symbol === botChartPair && (e.trigger ?? 0) > 0)
          .map((e) => ({
            qty: 0,
            price: e.trigger as number,
            side: botIsShort ? BotOrderSideEnum.sell : BotOrderSideEnum.buy,
            id: `trail-entry-${bot._id}-${e.symbol}`,
            type: DCAOrderTypeEnum.bo,
            label: 'Trailing base order',
            noLabel: false,
            draggable: false,
            pair: e.symbol,
            strategy: botIsShort ? StrategyEnum.short : StrategyEnum.long,
          })),
      [botTrailEntries, botChartPair, botIsShort, bot._id]
    );

    useEffect(() => {
      if (isGrid || chartDealId) {
        // While the Edit Deal form is open it owns `orders`: it recomputes them
        // from the settings being typed (BotFormProvider `feedChart`), so the
        // lines track the form instead of the deal's saved state. Writing our
        // static set here would race that recompute and the lines would flicker
        // back to the saved values on every keystroke. `transactions` and
        // `avgPrices` survive the recompute, so they stay ours — the fills and
        // the breakeven line keep showing.
        if (!dealEditFeedsChart) {
          exampleOrdersStore.setOrders(chartOrders);
        }
        exampleOrdersStore.setTransactions(chartTransactions);
        exampleOrdersStore.setAvgPrices(chartAvgPrices);
      } else {
        exampleOrdersStore.setOrders(trailEntryLines);
        exampleOrdersStore.setTransactions([]);
        exampleOrdersStore.setAvgPrices([]);
      }
      return () => {
        exampleOrdersStore.setOrders([]);
        exampleOrdersStore.setTransactions([]);
        exampleOrdersStore.setAvgPrices([]);
      };
    }, [
      isGrid,
      chartDealId,
      dealEditFeedsChart,
      chartOrders,
      chartTransactions,
      chartAvgPrices,
      trailEntryLines,
    ]);

    // Draw what the engine evaluates: fields bound to a global variable carry
    // the variable's value, not the literal saved on the bot.
    const withIndicatorVarValues = useIndicatorVarValues(
      isGrid
        ? null
        : ((bot as { vars?: BotVars | null } | undefined)?.vars ?? null)
    );
    useEffect(() => {
      if (isGrid) {
        return;
      }
      indicatorStore.setIndicators(
        ((bot as DCABot).settings.indicators ?? []).map(withIndicatorVarValues)
      );
    }, [isGrid, bot, withIndicatorVarValues]);

    useEffect(() => {
      if (bot?.type === BotTypesEnum.grid) {
        return;
      }
      indicatorStore.setChartIndicatorsContext(
        chartIndicatorsContextFromSettings((bot as DCABot).settings)
      );
    }, [bot]);

    const leftPanel = useMemo(
      () =>
        isLeftPanelCollapsed ? null : (
          // Hedge legs share the pair, so a single chart (the primary leg)
          // covers both — one chart, not two.
          <div className="h-full w-full">
            <UnfoldingChartPanel
              botId={bot._id}
              bot={bot}
              enabled
              className="h-full"
              overrideSymbol={dealSymbol}
              liquidationContext={chartLiquidationContext}
              chartRef={chartWidgetRef}
              extraOrderLines={dealDraftLines}
            />
            {/* Same, for a limit price in the deal view's action forms. */}
            <TVChartPicker
              chartRef={chartWidgetRef}
              isActive={dealPickerActive}
              onPick={onDealPricePick}
            />
            {/* Makes the TP/SL bullseyes in the Edit Deal form resolve a click
                on THIS chart to a price. Only armed while a picker is active,
                so normal chart interaction is untouched. */}
            <TVChartPicker
              chartRef={chartWidgetRef}
              isActive={!!activePickerField}
              onPick={handleChartPick}
              onActiveChange={onPickerActiveChanged}
            />
          </div>
        ),
      [
        isLeftPanelCollapsed,
        bot,
        dealSymbol,
        chartLiquidationContext,
        activePickerField,
        dealDraftLines,
        dealPickerActive,
        onDealPricePick,
        handleChartPick,
        onPickerActiveChanged,
      ]
    );

    const leftPanelClassName = useMemo(
      () => (isLeftPanelCollapsed ? '' : 'hidden md:block w-[640px]'),
      [isLeftPanelCollapsed]
    );

    // Bottom action bar: the registry's lifecycle actions (Start/Stop,
    // Restart, Edit) as buttons. `bot` is replaced on every socket tick
    // (~26x/s), so the button configs are keyed on what the buttons actually
    // show — rebuilding them every tick re-rendered the memoised
    // ResponsiveButtonRow at that rate (RenderLoopTripwire).
    const footerItems = buildSurfaceItems(
      'drawerFooter',
      botActions.bot,
      botActions.ctx
    );
    const footerItemsRef = useRef(footerItems);
    footerItemsRef.current = footerItems;
    const footerKey = footerItems
      .map(
        (i) =>
          `${i.id}:${i.label}:${i.disabled}:${i.pending}:${i.disabledReason ?? ''}`
      )
      .join('|');
    const runBotAction = botActions.run;
    const footerActionButtons = useMemo<ResponsiveButtonConfig[]>(
      () =>
        footerItemsRef.current.map((item) =>
          drawerFooterButton(item, () => runBotAction(item.id))
        ),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on footerKey
      [footerKey, runBotAction]
    );

    return (
      <DetailDrawer open={actualOpen} onOpenChange={handleDrawerOpenChange}>
        <DetailDrawerTrigger asChild>{children}</DetailDrawerTrigger>

        <DetailDrawerContent
          className="w-full max-w-none"
          showCloseButton={false}
          onClose={handleDrawerClose}
          botType={botType}
          leftPanel={leftPanel}
          leftPanelClassName={leftPanelClassName}
          fullWidth={fullWidth}
        >
          {viewMode === 'bot' ? (
            <Tabs
              value={activeTab}
              onValueChange={handleTabChange}
              paramKey="tab"
              paramSync={true}
              className="flex flex-col h-full"
            >
              <DetailDrawerHeader
                className={cn('relative', headerDecoration.className)}
              >
                <div className="flex w-full flex-col gap-md">
                  {/* Top row: Title and actions */}
                  <div className="flex w-full items-center justify-between gap-md">
                    <div className="flex flex-1 min-w-0 items-center gap-2 pr-4">
                      <StatusChip
                        status={bot.status}
                        botId={bot._id}
                        size="md"
                        chipStyle="solid"
                        dotOnly
                        className="shrink-0"
                      />
                      <DetailDrawerTitle className="min-w-0 truncate text-xl leading-tight sm:text-2xl xl:text-3xl">
                        <span title={bot.settings.name}>
                          {bot.settings.name}
                        </span>
                      </DetailDrawerTitle>
                      {signal ? (
                        <SignalLegProblemChip bot={signal} size="sm" />
                      ) : null}
                      {headerDecoration.adornment}
                      <StaleIndicator
                        componentId={`bot-details-${bot._id}`}
                        className="ml-2 shrink-0"
                      />
                    </div>

                    <div className="flex shrink-0 items-center gap-xs">
                      {/* Toggle left-attached panel (desktop only) */}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted hidden md:inline-flex"
                        aria-label={
                          isLeftPanelCollapsed
                            ? 'Show chart panel'
                            : 'Hide chart panel'
                        }
                        onClick={() =>
                          setLeftPanelCollapsed(!isLeftPanelCollapsed)
                        }
                      >
                        {isLeftPanelCollapsed ? (
                          <ChevronLeft className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </Button>
                      {isOwner && !signal && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                          aria-label="Share bot"
                          title="Share bot"
                          onClick={() => setShareDialogOpen(true)}
                        >
                          <Share2 className="h-4 w-4" />
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                            aria-label="Bot actions"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <BotActionsMenuItems
                          align="end"
                          className="w-56"
                          actions={botActions}
                          surface="drawerMenu"
                        />
                      </DropdownMenu>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                        aria-label="Close drawer"
                        onClick={handleDrawerClose}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Optional leg switcher — supplied by the hedge list
                      pages so the same drawer can flip between long /
                      short leg data without remounting. */}
                  {legSwitcher && !isHedge && (
                    <div className="flex items-center">{legSwitcher}</div>
                  )}

                  {/* Tabs (only in bot view) - Responsive tabs that convert to dropdown on mobile */}
                  <div className="flex items-center">
                    <TabsList
                      className={cn(
                        'grid w-full',
                        TAB_GRID_COLS[validTabs.length] ?? 'grid-cols-6'
                      )}
                      breakpoint={640}
                      value={activeTab}
                      onValueChange={handleTabChange}
                    >
                      <TabsTrigger value="performance">Overview</TabsTrigger>
                      {!isGrid && (
                        <TabsTrigger value="deals">Deals</TabsTrigger>
                      )}
                      {isGrid && (
                        <TabsTrigger value="orders">Orders</TabsTrigger>
                      )}
                      {!isGrid && (
                        <TabsTrigger value="stats">Stats</TabsTrigger>
                      )}
                      <TabsTrigger value="events">Events</TabsTrigger>
                      {signal && (
                        <TabsTrigger value="signals">
                          <span className="inline-flex items-center gap-1">
                            Signals
                            {activeTab !== 'signals' ? (
                              <SignalUnreadBadge
                                count={signal.unreadProblems}
                              />
                            ) : null}
                          </span>
                        </TabsTrigger>
                      )}
                      <TabsTrigger value="settings">Settings</TabsTrigger>
                      {!isGrid && (
                        <TabsTrigger value="webhook">
                          {signal ? 'Alert message' : 'Webhook'}
                        </TabsTrigger>
                      )}
                      {extensionTabs.map((tab) => (
                        <TabsTrigger key={tab.key} value={tab.key}>
                          {tab.label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </div>
                </div>
              </DetailDrawerHeader>

              <DetailDrawerBody
                className="px-4 py-3 sm:px-6 sm:py-6"
                fill={
                  dealsFillHeight ||
                  settingsFillHeight ||
                  !!extensionTabs.find((tab) => tab.key === activeTab)
                    ?.fillHeight
                }
              >
                {errorWarning && (
                  <BotErrorWarningAlert
                    severity={errorWarning.severity}
                    targets={errorWarning.targets}
                    onReviewEvents={goToEvents}
                    className=""
                  />
                )}
                <TabsContent
                  value="deals"
                  className={cn(
                    'mt-0 flex-1 overflow-hidden',
                    // The table fills the body and scrolls itself, header and
                    // pagination always on screen — like the bot list pages.
                    // No bottom-nav spacer: on mobile the drawer covers the
                    // nav and ends in its own action footer.
                    dealsFillHeight &&
                      'flex min-h-0 flex-col data-[state=inactive]:hidden'
                  )}
                >
                  <motion.div
                    key="deals-tab"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className={
                      dealsFillHeight ? 'flex min-h-0 flex-1 flex-col' : 'h-full'
                    }
                  >
                    {/* Deals widget — hedge shows both legs' deals combined
                        via the dedicated hedge query; non-hedge uses the
                        single-bot deals table. */}
                    {isHedge ? (
                      <OpenOrdersWidget
                        widgetId={`hedge-bot-${hedge?.wrapperId}-deals`}
                        data={{ trades: hedgeDealsAsOpenTrades }}
                        // Show the loading skeleton only while a fetch is in
                        // flight AND we have nothing to render yet. Once the
                        // first page of a large bot streams in, the table takes
                        // over and keeps filling incrementally — so we never
                        // block the whole widget on the full multi-page fetch,
                        // and never flash "No trades found" mid-load. Covers the
                        // initial load and a refetch over stale/empty cache.
                        externalLoading={
                          (hedgeDealsLoading || hedgeDealsFetching) &&
                          hedgeDealsAsOpenTrades.length === 0
                        }
                        loadingIndicator={<DealsLoadingIndicator />}
                        rawDeals={hedgeRawDeals as DCADeals[]}
                        enableStatusToggle={true}
                        onStatusFilterChange={setHedgeDealsStatus}
                        privacyMode={privacyMode}
                        // Click a deal -> open it IN-PLACE in this drawer (like
                        // the other bot drawers), not a second drawer on top.
                        selectedDealId={
                          navList ? (chartTrade?.id ?? null) : null
                        }
                        onTradeClick={(t, shown) =>
                          handleTradeSelect(
                            t as unknown as TradeDetails,
                            createDealNavList({
                              deals: shown as unknown as TradeDetails[],
                              tableId: `hedge-bot-${hedge?.wrapperId}-deals-trades-${hedgeDealsStatus}`,
                            })
                          )
                        }
                      />
                    ) : (
                      <DrawerWidgetRenderer
                        fill
                        botId={bot._id}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={dealWidgetWithProps}
                        onTradeSelect={handleTradeSelect}
                      />
                    )}
                  </motion.div>
                </TabsContent>

                <TabsContent value="performance" className="mt-0">
                  <motion.div
                    key="performance-tab"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-5"
                  >
                    {/* Performance widgets — hedge shows a combined block plus
                        each leg's widgets; non-hedge shows the single bot. */}
                    {isHedge && hedge ? (
                      <HedgeOverviewPanel
                        longBot={enrichedLongBot ?? hedge.longBot}
                        shortBot={enrichedShortBot ?? hedge.shortBot}
                        totalProfitUsd={hedge.totalProfitUsd}
                        unrealizedUsd={hedgeCombinedUnrealized}
                        unrealizedPending={hedgeCombinedPending}
                        privacyMode={privacyMode}
                        {...(signal ? { sideNoun: 'side' } : {})}
                        onTradeSelect={handleTradeSelect}
                      />
                    ) : (
                      <DrawerWidgetRenderer
                        botId={bot._id}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={drawerWidgets.filter(
                          (w) =>
                            ![
                              'drawer-bot-events',
                              'drawer-webhook-info',
                              'drawer-bot-settings',
                              'drawer-deals-table',
                              'drawer-orders-table',
                              'drawer-backtest-results',
                              'drawer-additional-details',
                            ].includes(w.type)
                        )}
                        onTradeSelect={handleTradeSelect}
                        onPairClick={handleDrawerPairSelect}
                      />
                    )}

                    {/* Bot ID — parent (hedge wrapper) takes precedence so
                        the user sees the id that owns the bot card / list
                        row, not the leg's nested id. */}
                    <div className="flex items-center justify-between rounded-lg bg-muted p-sm">
                      <div>
                        <span className="text-xs text-muted-foreground">
                          Bot ID
                        </span>
                        <div className="font-mono text-xs">
                          {parentBotId ?? bot._id}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              parentBotId ?? bot._id
                            );
                            toast.success('Bot ID copied');
                          } catch {
                            toast.error('Failed to copy');
                          }
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </motion.div>
                </TabsContent>

                {/* Statistics — the redesign's port of legacy main-dash's
                    "Bot Statistics" widget, rendered with the backtest-results
                    templates. Grid bots have no stats block, hence the gate.
                    `active` keeps the (separate) full-stats fetch from firing
                    until the tab is actually opened. */}
                {!isGrid && (
                  <TabsContent value="stats" className="mt-0">
                    <motion.div
                      key="stats-tab"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.2 }}
                    >
                      {isHedge && hedge ? (
                        (() => {
                          const legBot =
                            statsLeg === 'short'
                              ? hedge.shortBot
                              : hedge.longBot;
                          return (
                            <div className="space-y-4">
                              <Tabs
                                value={statsLeg}
                                onValueChange={(v) =>
                                  setStatsLeg(v as 'long' | 'short')
                                }
                              >
                                <TabsList>
                                  <TabsTrigger value="long">Long leg</TabsTrigger>
                                  <TabsTrigger value="short">
                                    Short leg
                                  </TabsTrigger>
                                </TabsList>
                              </Tabs>
                              {legBot ? (
                                <BotStatsTab
                                  key={legBot._id}
                                  botId={legBot._id}
                                  botType={
                                    hedge.isCombo
                                      ? BotTypesEnum.combo
                                      : BotTypesEnum.dca
                                  }
                                  bot={
                                    legBot as unknown as BotStatsTabProps['bot']
                                  }
                                  active={activeTab === 'stats'}
                                />
                              ) : (
                                <div className="rounded-lg bg-muted p-sm text-sm text-muted-foreground">
                                  This leg has no statistics.
                                </div>
                              )}
                            </div>
                          );
                        })()
                      ) : (
                        <BotStatsTab
                          botId={bot._id}
                          botType={type}
                          bot={bot as unknown as BotStatsTabProps['bot']}
                          active={activeTab === 'stats'}
                        />
                      )}
                    </motion.div>
                  </TabsContent>
                )}

                {isGrid && (
                  <TabsContent value="orders" className="mt-0">
                    <motion.div
                      key="orders-tab"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.2 }}
                    >
                      <DrawerWidgetRenderer
                        botId={bot._id}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={[{ type: 'drawer-grid-order-book' }]}
                      />
                    </motion.div>
                  </TabsContent>
                )}

                <TabsContent value="events" className="mt-0">
                  <motion.div
                    key="events-tab"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-5"
                  >
                    {/* Events — hedge fetches the MERGED hedge-level event
                        feed (the events widget keys off bot.type + wrapper id;
                        a hedge type makes the backend return both legs'
                        lifecycle events as one stream). Non-hedge shows the
                        single bot's events. */}
                    {isHedge && hedge ? (
                      <DrawerWidgetRenderer
                        botId={hedge.wrapperId}
                        bot={hedgeEventsBot ?? bot}
                        privacyMode={privacyMode}
                        widgets={[
                          {
                            type: 'drawer-bot-events',
                            botId: hedge.wrapperId,
                          },
                        ]}
                        onTradeSelect={handleTradeSelect}
                      />
                    ) : (
                      <DrawerWidgetRenderer
                        botId={parentBotId ?? bot._id}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={drawerWidgets.filter(
                          (w) => w.type === 'drawer-bot-events'
                        )}
                        onTradeSelect={handleTradeSelect}
                      />
                    )}
                  </motion.div>
                </TabsContent>

                {signal && hedge && (
                  <TabsContent value="signals" className="mt-0">
                    <motion.div
                      key="signals-tab"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-5"
                    >
                      <DrawerWidgetRenderer
                        botId={hedge.wrapperId}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={[
                          {
                            type: 'drawer-signal-log',
                            botId: hedge.wrapperId,
                            props: {
                              signalBot: signal,
                              active: activeTab === 'signals',
                              refreshKey: signalLogRefresh,
                            },
                          },
                        ]}
                        onTradeSelect={handleTradeSelect}
                      />
                    </motion.div>
                  </TabsContent>
                )}

                <TabsContent
                  value="settings"
                  className={cn(
                    'mt-0',
                    settingsFillHeight &&
                      'flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden'
                  )}
                >
                  <motion.div
                    key="settings-tab"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className={cn(
                      '-mt-5 sm:-mt-6',
                      settingsFillHeight && 'flex min-h-0 flex-1 flex-col'
                    )}
                  >
                    {/* Bot Settings — the ONE hedge tab with a sub-switch:
                        Hedge (shared TP/SL) / Long / Short, mirroring the new
                        hedge bot page. */}
                    {isHedge && hedge ? (
                      (() => {
                        const activeLegBot =
                          settingsLeg === 'short'
                            ? hedge.shortBot
                            : hedge.longBot;
                        return (
                          <div className="space-y-4 pt-5 sm:pt-6">
                            <Tabs
                              value={settingsLeg}
                              onValueChange={(v) =>
                                setSettingsLeg(v as 'hedge' | 'long' | 'short')
                              }
                            >
                              <TabsList>
                                <TabsTrigger value="hedge">
                                  {signal ? 'Signal' : 'Hedge'}
                                </TabsTrigger>
                                <TabsTrigger value="long">
                                  {signal ? 'Long side' : 'Long leg'}
                                </TabsTrigger>
                                <TabsTrigger value="short">
                                  {signal ? 'Short side' : 'Short leg'}
                                </TabsTrigger>
                              </TabsList>
                            </Tabs>
                            {settingsLeg === 'hedge' && signal ? (
                              <SignalSettingsCard
                                settings={signal.signalSettings}
                                symbol={signal.symbol}
                                exchange={signalBotExchange(signal)}
                              />
                            ) : settingsLeg === 'hedge' ? (
                              <HedgeSharedSettingsCard
                                settings={hedge.sharedSettings}
                              />
                            ) : activeLegBot ? (
                              <DrawerWidgetRenderer
                                botId={activeLegBot._id}
                                bot={activeLegBot}
                                privacyMode={privacyMode}
                                widgets={[
                                  {
                                    type: 'drawer-bot-settings',
                                    botId: activeLegBot._id,
                                  },
                                ]}
                                onTradeSelect={handleTradeSelect}
                              />
                            ) : (
                              <div className="rounded-lg bg-muted p-sm text-sm text-muted-foreground">
                                This leg has no settings.
                              </div>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      <DrawerWidgetRenderer
                        fill
                        botId={bot._id}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={[
                          { type: 'drawer-bot-settings', botId: bot._id },
                        ]}
                        onTradeSelect={handleTradeSelect}
                      />
                    )}
                  </motion.div>
                </TabsContent>

                <TabsContent value="webhook" className="mt-0">
                  <motion.div
                    key="webhook-tab"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-5"
                  >
                    {/* Webhook — hedge stacks both legs' webhook configs
                        (each leg has its own); non-hedge shows the single
                        bot's webhook. A Signal Bot has one uuid for both
                        sides: its alert message panel takes the place. */}
                    {signal && hedge ? (
                      <DrawerWidgetRenderer
                        botId={hedge.wrapperId}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={[
                          {
                            type: 'drawer-signal-alert',
                            botId: hedge.wrapperId,
                            props: {
                              signalBot: signal,
                              onTestSent: bumpSignalLog,
                            },
                          },
                        ]}
                      />
                    ) : isHedge && hedge ? (
                      <div className="space-y-5">
                        {[
                          { key: 'long' as const, bot: hedge.longBot },
                          { key: 'short' as const, bot: hedge.shortBot },
                        ]
                          .filter(
                            (l): l is { key: 'long' | 'short'; bot: DrawerBot } =>
                              !!l.bot
                          )
                          .map(({ key, bot: legBot }) => (
                            <section key={key} className="space-y-2">
                              <div className="text-xs font-semibold capitalize text-muted-foreground">
                                {key} leg
                                {legBot.settings?.name
                                  ? ` · ${legBot.settings.name}`
                                  : ''}
                              </div>
                              <DrawerWidgetRenderer
                                botId={legBot._id}
                                bot={legBot}
                                privacyMode={privacyMode}
                                widgets={[
                                  {
                                    type: 'drawer-webhook-info',
                                    botId: legBot._id,
                                    // A leg is asked for by its own id and engine.
                                    props: {
                                      webhookBotType:
                                        type === BotTypesEnum.hedgeCombo
                                          ? 'combo'
                                          : 'dca',
                                    },
                                  },
                                ]}
                                onTradeSelect={handleTradeSelect}
                              />
                            </section>
                          ))}
                      </div>
                    ) : (
                      <DrawerWidgetRenderer
                        botId={bot._id}
                        bot={bot}
                        privacyMode={privacyMode}
                        widgets={drawerWidgets
                          .filter((w) => w.type === 'drawer-webhook-info')
                          .map((w) => ({
                            ...w,
                            props: {
                              ...w.props,
                              webhookBotType:
                                type === BotTypesEnum.combo ? 'combo' : 'dca',
                            },
                          }))}
                        onTradeSelect={handleTradeSelect}
                      />
                    )}
                  </motion.div>
                </TabsContent>

                {extensionTabs.map((tab) => (
                  <TabsContent
                    key={tab.key}
                    value={tab.key}
                    className={cn(
                      'mt-0',
                      tab.fillHeight &&
                        'flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden'
                    )}
                  >
                    {tab.render({
                      bot,
                      botType: type,
                      viewOnly,
                      isHedge,
                      active: activeTab === tab.key,
                    })}
                  </TabsContent>
                ))}
              </DetailDrawerBody>

              {/* Bottom action bar — Stop (left), Restart, and a full-width
                  primary Edit (right), for every bot type. Mirrors the
                  edit/new bot form footer (without the backtest row). These
                  actions are intentionally NOT duplicated in the header ⋮
                  menu (see hideLifecycleActions above). Hidden for share-link
                  / non-owner viewers. */}
              {!viewOnly && footerActionButtons.length > 0 && (
                <div className="shrink-0 border-t border-border px-3 py-2 sm:px-4">
                  <ResponsiveButtonRow
                    buttons={footerActionButtons}
                    gap={8}
                    buffer={16}
                    alignment="left"
                    highestPriorityFullWidth
                    enableOverflowMenu
                    overflowMenuTriggerClassName="rounded-lg"
                  />
                </div>
              )}
            </Tabs>
          ) : viewMode === 'edit-deal' && editingTrade ? (
            <>
              <DetailDrawerHeader className="relative">
                <div className="flex w-full flex-col gap-md">
                  <div className="flex w-full items-center justify-between gap-md">
                    <div className="flex flex-1 min-w-0 items-center gap-sm pr-4">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="shrink-0 -ml-2"
                        onClick={handleBackToBot}
                      >
                        <ArrowLeft className="h-4 w-4 mr-2" />
                        Back
                      </Button>
                      <DetailDrawerTitle className="text-balance text-2xl leading-tight sm:text-3xl">
                        Edit Deal
                      </DetailDrawerTitle>
                    </div>

                    <div className="flex shrink-0 items-center gap-xs">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                        aria-label="Close drawer"
                        onClick={handleDrawerClose}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </DetailDrawerHeader>

              <DetailDrawerBody className="px-0 py-0">
                <DealEditDrawer
                  open
                  onClose={handleBackToBot}
                  trade={editingTrade}
                  botType={type}
                  botSettings={
                    bot.settings as unknown as Record<string, unknown>
                  }
                  inline
                  chartSync={dealEditFeedsChart}
                >
                  <div />
                </DealEditDrawer>
              </DetailDrawerBody>
            </>
          ) : (
            <>
              <DetailDrawerHeader className="relative">
                <div className="flex w-full flex-col gap-md">
                  <div className="flex w-full items-center justify-between gap-md">
                    <div className="flex flex-1 min-w-0 items-center gap-sm pr-4">
                      {selectedTrade && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="shrink-0 -ml-2"
                          onClick={handleBackToBot}
                        >
                          <ArrowLeft className="h-4 w-4 mr-2" />
                          Back
                        </Button>
                      )}
                      <DealNavTitle
                        nav={selectedTrade ? dealNav : null}
                        privacyMode={!!privacyMode}
                      >
                        <DetailDrawerTitle className="text-balance text-2xl leading-tight sm:text-3xl">
                          {selectedTrade
                            ? typeof selectedTrade.symbol === 'string'
                              ? selectedTrade.symbol
                              : selectedTrade.symbol.symbol
                            : bot.settings.name}
                        </DetailDrawerTitle>
                      </DealNavTitle>
                      {!selectedTrade && (
                        <StaleIndicator
                          componentId={`bot-details-${bot._id}`}
                          className="ml-2"
                        />
                      )}
                      {selectedTrade && (
                        <StatusChip
                          status={selectedTrade.status}
                          size="xs"
                          chipStyle="soft"
                        />
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-xs">
                      {dealNav && !isMobile && <DealNavArrows nav={dealNav} />}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                        aria-label="Close drawer"
                        onClick={handleDrawerClose}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </DetailDrawerHeader>

              {isMobile && selectedTrade ? (
                <Tabs
                  defaultValue="details"
                  className="flex flex-col flex-1 min-h-0 overflow-hidden"
                >
                  <div className="flex items-center gap-sm px-4 pt-3 pb-2 shrink-0">
                    <div className="min-w-0 flex-1">
                      <TabsList>
                        <TabsTrigger value="details">Details</TabsTrigger>
                        <TabsTrigger value="chart">Chart</TabsTrigger>
                      </TabsList>
                    </div>
                    {/* No room for them in a phone's header. */}
                    {dealNav && <DealNavArrows nav={dealNav} />}
                  </div>
                  {/* Kept mounted while hidden: unmounting the deal's orders
                      section on a switch to Chart clears the chart store's
                      order lines, leaving only the breakeven line. */}
                  <TabsContent
                    value="details"
                    forceMount
                    className="flex-1 min-h-0 overflow-auto px-4 py-5 custom-scrollbar mt-0 data-[state=inactive]:hidden"
                  >
                    <motion.div
                      key="trade-view"
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-5"
                    >
                      <DealDetailActions view={dealView} chartBeside={false} />
                      <TradeDetailContent
                        key={dealView.displayTrade.id}
                        trade={dealView.displayTrade}
                        completedOrders={selectedDealOrders.completedOrders}
                        pendingOrders={selectedDealOrders.pendingOrders}
                        isLoadingOrders={selectedDealOrdersLoading}
                        chartOrders={chartOrders}
                        chartTransactions={chartTransactions}
                        {...(rawDeal?.pendingAddFunds && {
                          pendingAddFunds: rawDeal.pendingAddFunds,
                        })}
                        {...(rawDeal?.pendingReduceFunds && {
                          pendingReduceFunds: rawDeal.pendingReduceFunds,
                        })}
                        {...(rawDeal?.fundsTriggers && {
                          fundsTriggers: rawDeal.fundsTriggers,
                        })}
                        {...(rawDeal?.dcaTrail && {
                          dcaTrail: rawDeal.dcaTrail,
                        })}
                        {...(rawDeal?.comboTrail && {
                          comboTrail: rawDeal.comboTrail,
                        })}
                      />
                    </motion.div>
                    {/* Spacer so the last item clears the floating bottom nav. */}
                    <div
                      aria-hidden="true"
                      className="h-[calc(4.5rem+env(safe-area-inset-bottom,0px))]"
                    />
                  </TabsContent>
                  {/* The drawer (z-[55]) covers the floating bottom nav, so
                      only the home-indicator inset needs clearing here. */}
                  <TabsContent
                    value="chart"
                    className="flex-1 min-h-0 mt-0 pb-[env(safe-area-inset-bottom,0px)]"
                  >
                    <UnfoldingChartPanel
                      botId={bot._id}
                      bot={bot}
                      enabled
                      className="h-full"
                      overrideSymbol={dealSymbol}
                      liquidationContext={chartLiquidationContext}
                    />
                  </TabsContent>
                </Tabs>
              ) : (
                <DetailDrawerBody className="px-4 py-5 sm:px-6 sm:py-6">
                  {selectedTrade && (
                    <motion.div
                      key="trade-view"
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-5"
                    >
                      <DealDetailActions
                        view={dealView}
                        chartBeside={!isLeftPanelCollapsed}
                      />
                      <TradeDetailContent
                        key={dealView.displayTrade.id}
                        trade={dealView.displayTrade}
                        completedOrders={selectedDealOrders.completedOrders}
                        pendingOrders={selectedDealOrders.pendingOrders}
                        isLoadingOrders={selectedDealOrdersLoading}
                        chartOrders={chartOrders}
                        chartTransactions={chartTransactions}
                        {...(rawDeal?.pendingAddFunds && {
                          pendingAddFunds: rawDeal.pendingAddFunds,
                        })}
                        {...(rawDeal?.pendingReduceFunds && {
                          pendingReduceFunds: rawDeal.pendingReduceFunds,
                        })}
                        {...(rawDeal?.fundsTriggers && {
                          fundsTriggers: rawDeal.fundsTriggers,
                        })}
                        {...(rawDeal?.dcaTrail && {
                          dcaTrail: rawDeal.dcaTrail,
                        })}
                        {...(rawDeal?.comboTrail && {
                          comboTrail: rawDeal.comboTrail,
                        })}
                      />
                    </motion.div>
                  )}
                </DetailDrawerBody>
              )}
            </>
          )}

          {/* Footer removed - all actions moved to header 3-dot menu */}
        </DetailDrawerContent>

        {/* Shared status / delete / success modals, driven by useBotActions. */}
        <BotActionsModals {...botActions.modalProps} />

        {/* Share dialog — only mounted for the bot's owner.
            ShareBotDialog handles the toggle mutation + URL build. */}
        {isOwner && (
          <ShareBotDialog
            open={shareDialogOpen}
            onOpenChange={setShareDialogOpen}
            botId={actionBotId}
            botName={bot.settings.name}
            botType={type}
            initialShareEnabled={
              (bot as DCABot & { share?: boolean }).share ?? false
            }
            initialShareId={
              (bot as DCABot & { shareId?: string | null }).shareId ?? null
            }
          />
        )}
      </DetailDrawer>
    );
  }
);

/**
 * The drawer, wrapped in the chart-picker context.
 *
 * `TradingTerminalUtilsProvider` has to sit ABOVE the drawer's two panels: the
 * bullseye lives in the Edit Deal form (right panel) and the chart it picks
 * from is the left panel. They only talk if they share one provider.
 */
export const BotDetailsDrawer: React.FC<BotDetailsDrawerProps> = (props) => (
  <TradingTerminalUtilsProvider>
    <BotDetailsDrawerInner {...props} />
  </TradingTerminalUtilsProvider>
);
