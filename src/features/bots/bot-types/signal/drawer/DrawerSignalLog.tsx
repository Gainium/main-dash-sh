/**
 * Signal history of a Signal Bot (main-app spec 347 §Signal log, §Reviewing
 * signals) — the bot drawer's "Signals" tab.
 *
 * Built on the same feed as the bot Events tab (`EventFeed` +
 * `BotEventsFilterBar`): the same search / time range / type / pair filters,
 * timeline-or-table layout, "Load more", empty states and "View Details"
 * dialog. Outcomes take the place of event types; "Problems only" sits next to
 * the search. A row's details hold the received message, the plan, the lag and
 * links to the deals it touched (they open in this drawer). Showing the tab
 * clears the bot's unread-problems count.
 */
import { AlertCircle } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import WebhooksDisabledWarning from '@/components/webhook/WebhooksDisabledWarning';
import { BotEventsFilterBar } from '@/components/widgets/bots/drawer/BotEventsFilterBar';
import { DrawerSection } from '@/components/widgets/bots/drawer/DrawerSection';
import {
  EventFeed,
  EventFeedCount,
} from '@/components/widgets/bots/drawer/EventFeed';
import {
  invalidateSignalBotCaches,
  useMarkSignalLogSeen,
  useSignalBotLog,
} from '@/hooks/useSignalBots';
import {
  EMPTY_BOT_EVENT_FILTERS,
  countActiveBotEventFilters,
  type EventFeedFilters,
} from '@/lib/botEventFilters';
import { dcaDealToOpenTrade } from '@/lib/utils/dcaDealToOpenTrade';
import type { DCADeals } from '@/types';
import type { SignalListBot, SignalLogOutcome } from '@/types/signalBot';

import { SIGNAL_OUTCOMES } from '../signalLogFormat';
import { SIGNAL_TOOLTIPS } from '../signalTooltips';
import { useSignalBotDeals } from '../useSignalBotDeals';
import { signalLogRow } from './signalLogRow';

const PAGE_SIZE = 10;

const OUTCOME_OPTIONS = SIGNAL_OUTCOMES.map((o) => ({
  value: o.value as SignalLogOutcome,
  label: o.label,
}));

const toMsOrUndefined = (local: string): number | undefined => {
  if (!local) return undefined;
  const t = new Date(local).getTime();
  return Number.isFinite(t) ? t : undefined;
};

const pairOptionsOf = (bot: SignalListBot) =>
  (bot.symbol ?? [])
    .map((s) => s.value)
    .filter((v): v is NonNullable<typeof v> => !!v?.symbol)
    .map((v) => ({
      symbol: v.symbol as string,
      label: v.baseAsset && v.quoteAsset ? `${v.baseAsset}/${v.quoteAsset}` : (v.symbol as string),
    }));

export interface DrawerSignalLogProps {
  widgetId: string;
  botId: string;
  /** The Signal Bot (list row): pairs, legs, max signal age. */
  signalBot: SignalListBot;
  /** Whether the tab is shown (clears the unread count when it is). */
  active?: boolean;
  /** Bumped by the alert panel after a test signal. */
  refreshKey?: number;
  /** The drawer's deal opener (a deal link opens the deal in the drawer). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onTradeSelect?: (trade: any) => void;
}

export const DrawerSignalLog: React.FC<DrawerSignalLogProps> = ({
  widgetId,
  botId,
  signalBot,
  active = true,
  refreshKey = 0,
  onTradeSelect,
}) => {
  const [filters, setFilters] = useState<EventFeedFilters<SignalLogOutcome>>(
    () => ({ ...EMPTY_BOT_EVENT_FILTERS, types: [] })
  );
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(filters.search.trim()), 300);
    return () => clearTimeout(handle);
  }, [filters.search]);
  const updateFilters = useCallback(
    (patch: Partial<EventFeedFilters<SignalLogOutcome>>) =>
      setFilters((prev) => ({ ...prev, ...patch })),
    []
  );

  const queryFilter = useMemo(() => {
    const from = toMsOrUndefined(filters.from);
    const to = toMsOrUndefined(filters.to);
    return {
      ...(filters.types.length ? { outcome: filters.types } : {}),
      ...(filters.symbol ? { symbol: filters.symbol } : {}),
      ...(problemsOnly ? { problemsOnly: true } : {}),
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
    };
  }, [filters.types, filters.symbol, filters.from, filters.to, problemsOnly, debouncedSearch]);
  useEffect(() => setVisibleCount(PAGE_SIZE), [queryFilter]);

  const { entries, total, isLoading, refetch, error } = useSignalBotLog(
    botId,
    0,
    visibleCount,
    queryFilter
  );
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  useEffect(() => {
    if (refreshKey) void refetchRef.current();
  }, [refreshKey]);

  // Showing the tab clears the bot's unread-problems count.
  const markSeen = useMarkSignalLogSeen();
  const markSeenRef = useRef(markSeen.mutate);
  markSeenRef.current = markSeen.mutate;
  useEffect(() => {
    if (active && botId && (signalBot.unreadProblems ?? 0) > 0) {
      markSeenRef.current(botId);
    }
  }, [active, botId, signalBot.unreadProblems]);

  const { deals } = useSignalBotDeals(signalBot);
  const onOpenDeal = useMemo(
    () =>
      onTradeSelect
        ? (deal: DCADeals) =>
            onTradeSelect({ ...dcaDealToOpenTrade(deal), hedge: true })
        : undefined,
    [onTradeSelect]
  );
  const maxAgeSec = signalBot.signalSettings?.maxSignalAgeSec ?? undefined;
  const rows = useMemo(
    () => entries.map((e) => signalLogRow(e, { deals, maxAgeSec, onOpenDeal })),
    [entries, deals, maxAgeSec, onOpenDeal]
  );
  const pairOptions = useMemo(() => pairOptionsOf(signalBot), [signalBot]);
  const isFiltered =
    problemsOnly ||
    !!debouncedSearch ||
    countActiveBotEventFilters(filters) > 0;

  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetchRef.current();
      invalidateSignalBotCaches();
    } finally {
      setRefreshing(false);
    }
  }, []);

  return (
    <DrawerSection
      widgetId={widgetId}
      widgetType="drawer-signal-log"
      title="Signals"
      bare
    >
      <div className="@container flex h-full w-full flex-col" data-testid="signal-log">
        <WebhooksDisabledWarning className="mb-sm" />
        <BotEventsFilterBar<SignalLogOutcome>
          filters={filters}
          pairOptions={pairOptions}
          typeOptions={OUTCOME_OPTIONS}
          typeLabels={{
            label: 'Outcome',
            allLabel: 'All outcomes',
            noun: 'outcomes',
          }}
          searchPlaceholder="Search signals, reason or signal id"
          extraControls={
            <Tooltip tooltip={SIGNAL_TOOLTIPS.problemsOnly}>
              <Label className="flex h-9 shrink-0 cursor-pointer items-center gap-xs whitespace-nowrap rounded-md border border-border/50 px-2 text-xs font-normal">
                <Switch
                  size="sm"
                  checked={problemsOnly}
                  onCheckedChange={setProblemsOnly}
                  aria-label="Problems only"
                  data-testid="signal-log-problems-only"
                />
                <span className="hidden @[500px]:inline">Problems only</span>
              </Label>
            </Tooltip>
          }
          onChange={updateFilters}
          onRefresh={() => void handleRefresh()}
          isRefreshing={refreshing}
        />
        {error ? (
          <Alert className="border-destructive/50 text-destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : isLoading && !entries.length ? (
          <div className="py-8 text-center text-muted-foreground">
            Loading signals...
          </div>
        ) : (
          <>
            <EventFeedCount
              total={total}
              isFiltered={isFiltered}
              singular="signal"
              plural="signals"
            />
            <div className="min-h-0 flex-1 overflow-hidden">
              <EventFeed
                rows={rows}
                total={total}
                isLoading={isLoading}
                isFiltered={isFiltered}
                onLoadMore={() => setVisibleCount((n) => n + PAGE_SIZE)}
                noun="signals"
                emptyHint="Signals will appear here as they arrive."
                tableId="signal-log-feed"
              />
            </div>
          </>
        )}
      </div>
    </DrawerSection>
  );
};

export default DrawerSignalLog;
