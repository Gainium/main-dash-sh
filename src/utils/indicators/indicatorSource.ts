/**
 * Indicator data source (spec 419): an indicator condition may read another
 * pair, or the same coin on another exchange. A source is refused wherever
 * the indicator's VALUE is used as a price or a distance on the traded pair,
 * and on types that read no candles.
 */
import { indicatorSourceAllowed as engineSourceAllowed } from '@gainium/backtester';
import type { DCABotSettings, ExchangeEnum } from '@/types';
import type { IndicatorConfig } from '@/types/indicators/indicators';
import { removePaperPrefix } from '@/utils/exchangeUtils';

type EngineIndicator = Parameters<typeof engineSourceAllowed>[0];
type EngineSettings = Parameters<typeof engineSourceAllowed>[1];

/**
 * The backtest engine's own rule, so the form, the browser backtest and the
 * server (which shares the engine) can never disagree.
 */
export function indicatorSourceAllowed(
  indicator: Pick<IndicatorConfig, 'type' | 'indicatorAction' | 'section'>,
  settings: Partial<DCABotSettings>
): boolean {
  return engineSourceAllowed(
    indicator as unknown as EngineIndicator,
    settings as unknown as EngineSettings
  );
}

export type IndicatorSource = {
  sourceSymbol: string;
  sourceExchange?: ExchangeEnum;
};

/**
 * The stored form of a source: `null` when it is the bot's own pair on the
 * bot's exchange (one representation for "no source"), the exchange left
 * out when it is the bot's.
 */
export function normalizeIndicatorSource(
  source: IndicatorSource | null,
  bot: { exchange?: ExchangeEnum | null; symbols: string[] }
): IndicatorSource | null {
  if (!source?.sourceSymbol) return null;
  const botExchange = bot.exchange ? removePaperPrefix(bot.exchange) : undefined;
  const exchange =
    source.sourceExchange && source.sourceExchange !== botExchange
      ? source.sourceExchange
      : undefined;
  if (!exchange && bot.symbols.length === 1 && bot.symbols[0] === source.sourceSymbol) {
    return null;
  }
  return exchange
    ? { sourceSymbol: source.sourceSymbol, sourceExchange: exchange }
    : { sourceSymbol: source.sourceSymbol };
}

/** The exchange whose candles (and timeframes) the indicator reads. */
export function indicatorDataExchange(
  indicator: Pick<IndicatorConfig, 'sourceSymbol' | 'sourceExchange'>,
  botExchange: ExchangeEnum | undefined
): ExchangeEnum | undefined {
  return indicator.sourceSymbol && indicator.sourceExchange
    ? indicator.sourceExchange
    : botExchange;
}
