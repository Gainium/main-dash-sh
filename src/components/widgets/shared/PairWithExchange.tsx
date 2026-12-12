import React from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { exchangeDisplayName, getProviderIcon } from '@/utils/exchangeUtils';
import CoinPair, { type CoinPairProps } from './CoinPair';
import ExchangeIcon from './ExchangeIcon';

export interface PairWithExchangeProps
  extends Pick<
    CoinPairProps,
    'baseAsset' | 'quoteAsset' | 'assetClass' | 'iconSize' | 'className'
  > {
  /** The venue the pair trades on (ExchangeEnum value, paper names allowed). */
  exchange: string;
  /**
   * Show the venue badge. Pass false where the venue is implied, e.g. a pair
   * on the bot's own exchange.
   */
  showExchange?: boolean;
}

/**
 * One pair on one venue, in a single line: base and quote icons as
 * `CoinPair` draws them, with the venue as a small badge on their corner.
 */
const PairWithExchange: React.FC<PairWithExchangeProps> = ({
  exchange,
  showExchange = true,
  iconSize = 'sm',
  ...pair
}) => {
  const icon = showExchange ? getProviderIcon(exchange) : '';
  const badge = icon ? (
    <Tooltip tooltip={exchangeDisplayName(exchange)}>
      <span data-pair-exchange={exchange} className="block">
        <ExchangeIcon
          icon={icon}
          size="w-3.5 h-3.5"
          className="p-[2px] ring-1 ring-background"
        />
      </span>
    </Tooltip>
  ) : undefined;

  return (
    <CoinPair
      {...pair}
      exchange={exchange}
      iconSize={iconSize}
      layout="horizontal"
      iconBadge={badge}
    />
  );
};

export default PairWithExchange;
