/**
 * Signal Bot create / edit page body — the standard bot page layout
 * (`BotPanelLayout`): the chart panel on the bot's pair, the form panel, and
 * the insights panel. A Signal Bot has no backtests, so its insights tabs are
 * its signal history and alert message (edit) — the same widgets the bot
 * drawer shows.
 */
import React from 'react';

import {
  BotPanelInsights,
  BotPanelLayout,
  type BotPanelInsightsTab,
} from '@/components/bots/panels';
import BotChartPanel from '@/components/bots/panels/contents/chart/BotChartPanel';
import type { PanelContentConfig } from '@/components/bots/panels/PanelContainer';
import WidgetContainer from '@/components/layout/WidgetContainer';
import EmptyState from '@/components/ui/empty-state';
import { useTradingPairsFromContext } from '@/contexts/ExchangeDataContext';
import { useSignalBots } from '@/hooks/useSignalBots';
import type { Symbols } from '@/types';

import { DrawerSignalAlert } from '../drawer/DrawerSignalAlert';
import { DrawerSignalLog } from '../drawer/DrawerSignalLog';
import { SignalBotForm, type SignalBotFormProps } from './SignalBotForm';

type Props = Omit<SignalBotFormProps, 'onChartChange'> & {
  /** Edit mode: the saved bot's id (its signals and alert message show). */
  botId?: string;
};

const SignalChartPanel: React.FC<{ pair?: string; exchange?: string }> = ({
  pair,
  exchange,
}) => {
  const { pairsByExchange } = useTradingPairsFromContext();
  const availableSymbols = React.useMemo(() => {
    if (!exchange) return [];
    return ((pairsByExchange?.[exchange] ?? []).map((p) => ({
      ...p,
      maxOrders: 0,
      crossAvailable: p.crossAvailable ?? false,
    })) ?? []) as Symbols[];
  }, [exchange, pairsByExchange]);
  if (!pair || !exchange) {
    return <EmptyState size="widget" title="Pick a pair" />;
  }
  const symbol = `${pair}@${exchange}`;
  return (
    <BotChartPanel
      widgetId="signal-bot-chart"
      className="h-full"
      symbol={symbol}
      data={{ symbol, exchange }}
      availableSymbols={availableSymbols}
    />
  );
};

export const SignalBotFormLayout: React.FC<Props> = ({ botId, ...formProps }) => {
  const [chart, setChart] = React.useState<{ pair?: string; exchange?: string }>(
    {}
  );
  const handleChartChange = React.useCallback(
    (next: { pair?: string; exchange?: string }) =>
      setChart((prev) =>
        prev.pair === next.pair && prev.exchange === next.exchange ? prev : next
      ),
    []
  );

  // The saved bot as a list row (the drawer widgets read that shape).
  const { bots } = useSignalBots({ enabled: !!botId });
  const signalBot = botId ? bots.find((b) => b._id === botId) : undefined;
  const [logRefresh, setLogRefresh] = React.useState(0);

  const formPanel: PanelContentConfig = {
    content: <SignalBotForm {...formProps} onChartChange={handleChartChange} />,
    contentClassName: 'flex h-full flex-col',
    containerClassName: 'min-h-[360px]',
  };
  const chartPanel: PanelContentConfig = {
    content: (
      <SignalChartPanel
        {...(chart.pair ? { pair: chart.pair } : {})}
        {...(chart.exchange ? { exchange: chart.exchange } : {})}
      />
    ),
    contentClassName: 'flex h-full flex-col',
    containerClassName: 'min-h-[360px]',
  };

  const tabs: BotPanelInsightsTab[] = signalBot
    ? [
        {
          key: 'signals',
          title: 'Signals',
          content: (
            <div className="h-full p-2">
              <DrawerSignalLog
                widgetId="signal-form-signals"
                botId={signalBot._id}
                signalBot={signalBot}
                refreshKey={logRefresh}
              />
            </div>
          ),
        },
        {
          key: 'alert',
          title: 'Alert message',
          content: (
            <div className="p-2">
              <DrawerSignalAlert
                widgetId="signal-form-alert"
                signalBot={signalBot}
                onTestSent={() => setLogRefresh((n) => n + 1)}
              />
            </div>
          ),
        },
      ]
    : [
        {
          key: 'alert',
          title: 'Alert message',
          content: (
            <EmptyState size="widget" title="Available once the bot is created" />
          ),
        },
      ];

  return (
    <WidgetContainer layout="flex">
    <BotPanelLayout
      chart={chartPanel}
      form={formPanel}
      insights={<BotPanelInsights tabs={tabs} />}
      className="flex-1"
      botType="signal"
      mobileFullscreen
      mobileTabLabels={{ insights: signalBot ? 'Signals' : 'Alert message' }}
      scrollable
    />
    </WidgetContainer>
  );
};

export default SignalBotFormLayout;
