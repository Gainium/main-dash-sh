/**
 * Signal history of a Signal Bot (main-app spec 347 §Signal log, §Reviewing
 * signals) — the bot drawer's "Signals" tab.
 *
 * Built on the same feed as the bot Events tab (`EventFeed`): a server-paged
 * table with the table's own search, time / outcome / pair filters, pages and
 * refresh, as a timeline or a table. Outcomes take the place of event types;
 * "Problems only" sits in the table's toolbar. A row's details hold the
 * received message, the plan, the lag and links to the deals it touched (they
 * open in this drawer). Showing the tab clears the bot's unread-problems
 * count.
 */
import { AlertCircle } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import WebhooksDisabledWarning from '@/components/webhook/WebhooksDisabledWarning';
import { DrawerSection } from '@/components/widgets/bots/drawer/DrawerSection';
import {
  EventFeed,
  type EventFeedOption,
  type EventFeedQuery,
} from '@/components/widgets/bots/drawer/EventFeed';
import {
  invalidateSignalBotCaches,
  useMarkSignalLogSeen,
  useSignalBotLog,
} from '@/hooks/useSignalBots';
import { dcaDealToOpenTrade } from '@/lib/utils/dcaDealToOpenTrade';
import type { DCADeals } from '@/types';
import type { SignalListBot, SignalLogOutcome } from '@/types/signalBot';

import { SIGNAL_OUTCOMES } from '../signalLogFormat';
import { SIGNAL_TOOLTIPS } from '../signalTooltips';
import { useSignalBotDeals } from '../useSignalBotDeals';
import { signalLogRow } from './signalLogRow';

const OUTCOME_OPTIONS: EventFeedOption[] = SIGNAL_OUTCOMES.map((o) => ({
  value: o.value,
  label: o.label,
}));


const pairOptionsOf = (bot: SignalListBot) =>
  (bot.symbol ?? [])
    .map((s) => s.value)
    .filter((v): v is NonNullable<typeof v> => !!v?.symbol)
    .map((v) => ({
      value: v.symbol as string,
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
  const [problemsOnly, setProblemsOnly] = useState(false);
  // The feed's table reports page, search and filters.
  const [feedQuery, setFeedQuery] = useState<EventFeedQuery>({
    page: 0,
    pageSize: 10,
    search: '',
    types: [],
    symbols: [],
  });
  const queryFilter = useMemo(
    () => ({
      ...(feedQuery.types.length
        ? { outcome: feedQuery.types as SignalLogOutcome[] }
        : {}),
      ...(feedQuery.symbols[0] ? { symbol: feedQuery.symbols[0] } : {}),
      ...(problemsOnly ? { problemsOnly: true } : {}),
      ...(feedQuery.from !== undefined ? { from: feedQuery.from } : {}),
      ...(feedQuery.to !== undefined ? { to: feedQuery.to } : {}),
      ...(feedQuery.search ? { search: feedQuery.search } : {}),
    }),
    [feedQuery, problemsOnly]
  );

  const { entries, total, isLoading, isFetching, refetch, error } =
    useSignalBotLog(botId, feedQuery.page, feedQuery.pageSize, queryFilter);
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
  const handleRefresh = useCallback(async () => {
    await refetchRef.current();
    invalidateSignalBotCaches();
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
          <div className="min-h-0 flex-1 overflow-hidden">
            <EventFeed
              rows={rows}
              total={total}
              isFetching={isFetching}
              tableId="signal-log-feed"
              eventHeader="Signal"
              typeOptions={OUTCOME_OPTIONS}
              pairOptions={pairOptions}
              onQueryChange={setFeedQuery}
              onRefresh={handleRefresh}
              toolbarActions={
                <Tooltip tooltip={SIGNAL_TOOLTIPS.problemsOnly}>
                  <Label className="flex h-9 shrink-0 cursor-pointer items-center gap-xs whitespace-nowrap rounded-md px-2 text-xs font-normal">
                    <Switch
                      size="sm"
                      checked={problemsOnly}
                      onCheckedChange={setProblemsOnly}
                      aria-label="Problems only"
                      data-testid="signal-log-problems-only"
                    />
                    <span>Problems only</span>
                  </Label>
                </Tooltip>
              }
              noun="signals"
              emptyHint="Signals will appear here as they arrive."
            />
          </div>
        )}
      </div>
    </DrawerSection>
  );
};

export default DrawerSignalLog;
