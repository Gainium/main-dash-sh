import { ExchangeEnum } from '@/types/exchange.types';

/**
 * Exchanges with unlimited trading on the free plan, and how a connection
 * proves it — mirrors `unlimitedTradingExchanges` in main-app's types.ts.
 * The proof is stored per connection as `affiliate`; this list only says
 * where it can be earned.
 *  - builderFee: the wallet approves our builder fee (Hyperliquid, Aster)
 *  - referral: the account was registered through our affiliate link
 */
export const unlimitedTradingExchanges: Partial<
  Record<ExchangeEnum, 'builderFee' | 'referral'>
> = {
  [ExchangeEnum.hyperliquid]: 'builderFee',
  [ExchangeEnum.hyperliquidLinear]: 'builderFee',
  [ExchangeEnum.hyperliquidAll]: 'builderFee',
  [ExchangeEnum.aster]: 'builderFee',
  [ExchangeEnum.asterUsdm]: 'builderFee',
  [ExchangeEnum.asterAll]: 'builderFee',
};

export const offersUnlimitedTrading = (provider?: string) =>
  !!provider && provider in unlimitedTradingExchanges;

export type BuilderFeeMarket = 'spot' | 'perps';

/**
 * Builder-fee venues as the dashboard shows them — mirrors main-app's
 * `core/src/exchange/builderFeeVenues.ts` (legs and fees must match it; the
 * connector puts these fees on the orders).
 */
export type BuilderFeeVenue = {
  /** Shown to users. */
  name: string;
  /** Live legs and the fee their orders carry, in tenths of a basis point. */
  legs: Partial<
    Record<ExchangeEnum, { market: BuilderFeeMarket; feeTenthBp: number }>
  >;
  /** The note under "Integration type" for a Free-mode connection. */
  connectNote: string;
  /** Help article on unlimited trading through this venue. */
  helpUrl: string;
};

export const builderFeeVenues: readonly BuilderFeeVenue[] = [
  {
    name: 'Hyperliquid',
    legs: {
      [ExchangeEnum.hyperliquid]: { market: 'spot', feeTenthBp: 70 },
      [ExchangeEnum.hyperliquidLinear]: { market: 'perps', feeTenthBp: 45 },
    },
    connectNote:
      'You can use Hyperliquid for unlimited trading. We will add builder fees to your trades: 0.07% for spot and 0.045% for perpetuals (fee will be added only when fee asset is USDC). No credits will be used to run your bots.',
    helpUrl: '/help/unlimited-trading-hyperliquid',
  },
  {
    name: 'Aster',
    legs: {
      [ExchangeEnum.aster]: { market: 'spot', feeTenthBp: 70 },
      [ExchangeEnum.asterUsdm]: { market: 'perps', feeTenthBp: 45 },
    },
    connectNote:
      'You can use Aster for unlimited trading. We will add builder fees to your trades: 0.07% for spot and 0.045% for perpetuals. No credits will be used to run your bots.',
    helpUrl: '/help/unlimited-trading-aster',
  },
];

/** The same note for a Regular connection, on any builder-fee venue. */
export const regularConnectNote =
  "Regular connection: Gainium adds no builder fee to your trades. Your bots use your plan's credits. The exchange's own trading fees still apply.";

/**
 * The builder-fee venue a provider belongs to. `…All` selections count as
 * their venue (the form offers them), paper twins never do.
 */
export const builderFeeVenueOf = (
  provider?: string | null
): BuilderFeeVenue | null => {
  if (!provider || unlimitedTradingExchanges[provider as ExchangeEnum] !== 'builderFee') {
    return null;
  }
  return (
    builderFeeVenues.find(
      (v) =>
        Object.prototype.hasOwnProperty.call(v.legs, provider) ||
        provider.toLowerCase().startsWith(v.name.toLowerCase())
    ) ?? null
  );
};

/** 45 → "0.045%". */
export const tenthBpToPercent = (fee: number): string =>
  `${+(fee / 1000).toFixed(4)}%`;
