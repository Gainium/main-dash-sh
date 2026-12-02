/**
 * Signal Bot — list page. Route: `/signal`.
 *
 * One row per Signal Bot container (both legs together): name, exchange,
 * pairs, status, open deals and profit, with start/stop/edit/delete. A
 * second tab lists the merged deals of every Signal Bot with their direction.
 */
import { Plus } from 'lucide-react';
import React from 'react';
import { useNavigate } from 'react-router-dom';

import MainLayout from '@/components/layout/MainLayout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import EmptyState from '@/components/ui/empty-state';
import { InlineError } from '@/components/ui/inline-error';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import Widget from '@/components/ui/widget';
import ExchangeIcon from '@/components/widgets/shared/ExchangeIcon';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { SignalBotActions } from '@/features/bots/bot-types/signal/SignalBotActions';
import {
  SignalLastSignal,
  SignalUnreadBadge,
} from '@/features/bots/bot-types/signal/SignalLastSignal';
import { SIGNAL_TOOLTIPS } from '@/features/bots/bot-types/signal/signalTooltips';
import { SignalDealsTable } from '@/features/bots/bot-types/signal/SignalDealsTable';
import {
  signalBotOpenDeals,
  signalBotProfitUsd,
} from '@/features/bots/bot-types/signal/signalBotStatus';
import { SignalStatusBadge } from '@/features/bots/bot-types/signal/SignalStatusBadge';
import {
  primaryLeg,
  signalBotName,
  signalBotPairs,
} from '@/features/bots/bot-types/signal/form/signalFormModel';
import { useSignalBots } from '@/hooks/useSignalBots';
import { useIsReadOnly } from '@/lib/demoMode';
import type { SignalBot } from '@/types/signalBot';
import { getBotTypeIcon } from '@/utils/botUtils';
import { getProviderIcon } from '@/utils/exchangeUtils';
import { SignalAccessGuard } from './SignalAccessGuard';

const SignalIcon = getBotTypeIcon('signal');

const formatProfit = (bot: SignalBot) => {
  const v = signalBotProfitUsd(bot);
  if (v === undefined || v === null || !Number.isFinite(v)) return '';
  return `${v > 0 ? '+' : v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
};

const PairsCell: React.FC<{ pairs: string[] }> = ({ pairs }) => {
  const shown = pairs.slice(0, 3);
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((p) => (
        <Badge key={p} variant="outline">
          {p}
        </Badge>
      ))}
      {pairs.length > shown.length ? (
        <Badge variant="outline">+{pairs.length - shown.length}</Badge>
      ) : null}
    </span>
  );
};

const SignalBotsTable: React.FC<{ bots: SignalBot[] }> = ({ bots }) => {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto" data-testid="signal-bots-table">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground border-b border-border">
            <th className="py-xs pr-sm font-medium">Name</th>
            <th className="py-xs pr-sm font-medium">Exchange</th>
            <th className="py-xs pr-sm font-medium">Pairs</th>
            <th className="py-xs pr-sm font-medium">Status</th>
            <th className="py-xs pr-sm font-medium">
              <span className="inline-flex items-center gap-1">
                Last signal
                <Tooltip tooltip={SIGNAL_TOOLTIPS.lastSignal}>
                  <InfoIcon />
                </Tooltip>
              </span>
            </th>
            <th className="py-xs pr-sm font-medium text-right">Open deals</th>
            <th className="py-xs pr-sm font-medium text-right">Profit</th>
            <th className="py-xs font-medium" />
          </tr>
        </thead>
        <tbody>
          {bots.map((bot) => {
            const leg = primaryLeg(bot);
            const profit = signalBotProfitUsd(bot) ?? 0;
            return (
              <tr
                key={bot._id}
                className="border-b border-border/50 cursor-pointer hover:bg-muted/30"
                onClick={() => navigate(`/signal/${bot._id}`)}
              >
                <td className="py-xs pr-sm font-medium">
                  <span className="inline-flex items-center gap-xs">
                    {signalBotName(bot)}
                    <SignalUnreadBadge count={bot.unreadProblems} />
                  </span>
                </td>
                <td className="py-xs pr-sm">
                  {leg?.exchange ? (
                    <span className="flex items-center gap-xs">
                      <ExchangeIcon
                        icon={getProviderIcon(String(leg.exchange))}
                        size="w-4 h-4"
                      />
                      {String(leg.exchange)}
                    </span>
                  ) : null}
                </td>
                <td className="py-xs pr-sm">
                  <PairsCell pairs={signalBotPairs(bot)} />
                </td>
                <td className="py-xs pr-sm">
                  <SignalStatusBadge bot={bot} />
                </td>
                <td className="py-xs pr-sm">
                  <SignalLastSignal last={bot.lastSignal} showSymbol />
                </td>
                <td className="py-xs pr-sm text-right tabular-nums">
                  {signalBotOpenDeals(bot)}
                </td>
                <td
                  className={`py-xs pr-sm text-right tabular-nums ${
                    profit > 0 ? 'text-profit' : profit < 0 ? 'text-loss' : ''
                  }`}
                >
                  {formatProfit(bot)}
                </td>
                <td className="py-xs">
                  <div className="flex justify-end">
                    <SignalBotActions bot={bot} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/** Deals of every Signal Bot, one merged table per bot. */
const AllSignalDeals: React.FC<{ bots: SignalBot[] }> = ({ bots }) => {
  if (!bots.length) {
    return <EmptyState size="widget" title="No deals yet" />;
  }
  return (
    <div className="flex flex-col gap-md">
      {bots.map((bot) => (
        <div key={bot._id} className="flex flex-col gap-xs">
          <div className="text-sm font-medium">{signalBotName(bot)}</div>
          <SignalDealsTable bot={bot} />
        </div>
      ))}
    </div>
  );
};

const SignalBotsBody: React.FC = () => {
  const navigate = useNavigate();
  const readOnly = useIsReadOnly();
  const { bots, isLoading, error } = useSignalBots();
  const [tab, setTab] = React.useState<'bots' | 'deals'>('bots');

  return (
    <div className="flex flex-col gap-md p-sm sm:p-md">
      <Widget className="p-md" overflow="visible">
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as 'bots' | 'deals')}
        >
          <div className="flex flex-wrap items-center justify-between gap-xs mb-sm">
            <TabsList className="w-auto!" fullWidth={false}>
              <TabsTrigger value="bots">Bots</TabsTrigger>
              <TabsTrigger value="deals">Deals</TabsTrigger>
            </TabsList>
            {readOnly ? null : (
              <Tooltip tooltip={SIGNAL_TOOLTIPS.newBot}>
                <Button
                  size="sm"
                  onClick={() => navigate('/signal/new')}
                  data-testid="signal-new"
                >
                  <Plus className="h-4 w-4" />
                  New Signal Bot
                </Button>
              </Tooltip>
            )}
          </div>
          <TabsContent value="bots" className="mt-0">
            {error ? (
              <InlineError
                title="Could not load Signal Bots"
                message={error}
              />
            ) : !isLoading && bots.length === 0 ? (
              <EmptyState
                size="widget"
                icon={<SignalIcon className="h-10 w-10" />}
                title="No Signal Bots yet"
                {...(readOnly
                  ? {}
                  : {
                      action: {
                        label: 'New Signal Bot',
                        onClick: () => navigate('/signal/new'),
                        icon: <Plus className="h-4 w-4" />,
                      },
                    })}
              />
            ) : (
              <SignalBotsTable bots={bots} />
            )}
          </TabsContent>
          <TabsContent value="deals" className="mt-0">
            {tab === 'deals' ? <AllSignalDeals bots={bots} /> : null}
          </TabsContent>
        </Tabs>
      </Widget>
    </div>
  );
};

const SignalBots: React.FC = () => (
  <SignalAccessGuard>
    <MainLayout pageTitle="Signal Bots" activePage="/signal" fullyScrollable>
      <SignalBotsBody />
    </MainLayout>
  </SignalAccessGuard>
);

export default SignalBots;
