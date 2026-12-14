import { ExchangeEnum } from '@/types/exchange.types';

/**
 * Gainium's builder address on a builder-fee venue, from main-app's public
 * `/broker-codes` route (one row per venue: Hyperliquid's under
 * `hyperliquid`, Aster's under `asterUsdm`). Undefined when the route is
 * unreachable or has no row for the venue; callers must then refuse to
 * continue rather than connect without the approval.
 */
export const fetchBuilderAddress = async (
  exchange: ExchangeEnum,
  fetchImpl: typeof fetch = fetch
): Promise<string | undefined> => {
  const apiEndpoint =
    import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
  // Join with an explicit `/`. This call was ported from legacy main-dash,
  // where `NEXT_PUBLIC_SERVER` ends in a slash — `VITE_API_ENDPOINT` does
  // not, so the bare concatenation resolved to the host
  // `api.gainium.iobroker-codes` (NXDOMAIN).
  return fetchImpl(`${apiEndpoint.replace(/\/+$/, '')}/broker-codes`)
    .then((res) => res.json())
    .then(
      (data: { exchange: ExchangeEnum; code: string }[]) =>
        data.find((bc) => bc.exchange === exchange)?.code || undefined
    )
    .catch(() => undefined);
};
