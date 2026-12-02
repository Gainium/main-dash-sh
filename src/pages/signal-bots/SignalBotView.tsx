/**
 * Signal Bot — bot page. Route: `/signal/:id`.
 *
 * Header with status, last signal and actions, the alert message panel
 * (webhook URL, the messages to paste into TradingView, test signals), the
 * merged deals of both legs and the signal log (unread-problems badge, cleared
 * when the tab is opened).
 */
import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import MainLayout from '@/components/layout/MainLayout';
import { Badge } from '@/components/ui/badge';
import EmptyState from '@/components/ui/empty-state';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import Widget from '@/components/ui/widget';
import ExchangeIcon from '@/components/widgets/shared/ExchangeIcon';
import { SignalBotActions } from '@/features/bots/bot-types/signal/SignalBotActions';
import { SignalDealsTable } from '@/features/bots/bot-types/signal/SignalDealsTable';
import { SignalLogTable } from '@/features/bots/bot-types/signal/SignalLogTable';
import { SignalStatusBadge } from '@/features/bots/bot-types/signal/SignalStatusBadge';
import { SignalWebhookPanel } from '@/features/bots/bot-types/signal/SignalWebhookPanel';
import {
  formFromSignalBot,
  primaryLeg,
  signalBotName,
  signalBotPairs,
} from '@/features/bots/bot-types/signal/form/signalFormModel';
import {
  SignalLastSignal,
  SignalUnreadBadge,
} from '@/features/bots/bot-types/signal/SignalLastSignal';
import {
  legProblemReason,
  signalLegProblem,
} from '@/features/bots/bot-types/signal/signalBotStatus';
import {
  invalidateSignalBotCaches,
  useMarkSignalLogSeen,
  useSignalBot,
} from '@/hooks/useSignalBots';
import { getProviderIcon } from '@/utils/exchangeUtils';
import { SignalAccessGuard } from './SignalAccessGuard';

type Tab = 'deals' | 'log';

const SignalBotViewBody: React.FC<{ id: string }> = ({ id }) => {
  const navigate = useNavigate();
  const { bot, isLoading, error } = useSignalBot(id);
  const [tab, setTab] = React.useState<Tab>('deals');
  const [logRefresh, setLogRefresh] = React.useState(0);
  const markSeen = useMarkSignalLogSeen();
  const markSeenRef = React.useRef(markSeen.mutate);
  markSeenRef.current = markSeen.mutate;
  const botId = bot?._id;

  // Opening the Signal log tab clears the bot's unread-problems count.
  React.useEffect(() => {
    if (tab === 'log' && botId) markSeenRef.current(botId);
  }, [tab, botId]);

  const handleTestSent = React.useCallback(() => {
    setLogRefresh((n) => n + 1);
    invalidateSignalBotCaches();
  }, []);

  if (!bot) {
    if (isLoading) return null;
    return (
      <EmptyState
        size="page"
        title="Signal Bot not found"
        {...(error ? { description: error } : {})}
        action={{
          label: 'Back to Signal Bots',
          onClick: () => navigate('/signal'),
        }}
      />
    );
  }

  const leg = primaryLeg(bot);
  const form = formFromSignalBot(bot);
  const pairs = signalBotPairs(bot);
  const legProblem = signalLegProblem(bot);

  return (
    <div className="flex flex-col gap-md p-sm sm:p-md">
      <Widget className="p-md" overflow="visible">
        <div className="flex flex-col gap-sm sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-xs">
            <div className="flex flex-wrap items-center gap-xs">
              <h1 className="text-lg font-semibold">{signalBotName(bot)}</h1>
              <SignalStatusBadge bot={bot} />
            </div>
            <div className="flex flex-wrap items-center gap-xs text-sm">
              <span className="text-muted-foreground">Last signal</span>
              <SignalLastSignal last={bot.lastSignal} showSymbol />
            </div>
            <div className="flex flex-wrap items-center gap-xs text-sm text-muted-foreground">
              {leg?.exchange ? (
                <span className="flex items-center gap-xs">
                  <ExchangeIcon
                    icon={getProviderIcon(String(leg.exchange))}
                    size="w-4 h-4"
                  />
                  {String(leg.exchange)}
                </span>
              ) : null}
              {pairs.map((p) => (
                <Badge key={p} variant="outline">
                  {p}
                </Badge>
              ))}
            </div>
            {bot.statusReason && bot.status === 'error' ? (
              <p className="text-sm text-loss">{bot.statusReason}</p>
            ) : null}
            {legProblem ? (
              <p
                className="max-w-3xl text-sm text-warning"
                data-testid="signal-leg-problem-reason"
              >
                {legProblemReason(legProblem)}
              </p>
            ) : null}
          </div>
          <SignalBotActions bot={bot} afterDelete="/signal" />
        </div>
      </Widget>

      {bot.uuid ? (
        <SignalWebhookPanel
          uuid={bot.uuid}
          allowShort={form.allowShort}
          pairs={pairs}
          {...(leg?.exchange ? { exchange: String(leg.exchange) } : {})}
          onTestSent={handleTestSent}
          {...(typeof bot.paperContext === 'boolean'
            ? { paperContext: bot.paperContext }
            : {})}
        />
      ) : null}

      <Widget className="p-md" overflow="visible">
        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <TabsList className="w-auto! mb-sm" fullWidth={false}>
            <TabsTrigger value="deals">Deals</TabsTrigger>
            <TabsTrigger value="log">
              <span className="inline-flex items-center gap-xs">
                Signal log
                {tab !== 'log' ? (
                  <SignalUnreadBadge count={bot.unreadProblems} />
                ) : null}
              </span>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="deals" className="mt-0">
            <SignalDealsTable bot={bot} />
          </TabsContent>
          <TabsContent value="log" className="mt-0">
            {tab === 'log' ? (
              <SignalLogTable bot={bot} refreshKey={logRefresh} />
            ) : null}
          </TabsContent>
        </Tabs>
      </Widget>
    </div>
  );
};

const SignalBotView: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  return (
    <SignalAccessGuard>
      <MainLayout
        pageTitle="Signal Bot"
        activePage="/signal"
        fullyScrollable
        navigationBack
      >
        <SignalBotViewBody id={id} />
      </MainLayout>
    </SignalAccessGuard>
  );
};

export default SignalBotView;
