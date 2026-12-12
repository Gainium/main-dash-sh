type StartPriceSettings = {
  startPrice?: string;
  useStartPrice?: boolean;
};

/**
 * The two prices the grid Start dialog builds its order preview from.
 *
 * `lp` is the price the grid sits at right now: the user's custom start price
 * when one is set, otherwise the live ticker. `startPrice` is the grid's
 * anchor: the custom start price, else the bot's stored `initialPrice`, else
 * `lp`.
 *
 * A bot that has never run is stored with `initialPrice: 0`, so 0 means
 * "unset" here, as it does in the legacy dashboard. Anchoring the grid at 0
 * puts every level above the price and sizes every order at the exchange
 * minimum.
 */
export const resolveGridStartPrices = (
  settings: StartPriceSettings,
  storedInitialPrice: number | null | undefined,
  latestPrice: number
): { lp: number; startPrice: number } => {
  const customStart =
    settings.useStartPrice &&
    settings.startPrice &&
    settings.startPrice !== '0'
      ? +settings.startPrice
      : null;
  const lp = customStart ?? latestPrice;
  return { lp, startPrice: customStart ?? (storedInitialPrice || lp) };
};
