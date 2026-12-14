import type {
  ExchangeHandler,
  ExchangeConfig,
  LibrarySymbolInfo,
  ResolutionString,
  SubscribeBarsCallback,
  Bar,
} from '../types';
import { binanceHandler } from './binance';
import { isAsterTestnet } from '@/utils/aster';

/**
 * Aster spot and perpetuals. Its market streams are Binance's (same kline
 * payload, same interval names), served from Aster's own hosts (`sstream`
 * for spot, `fstream` for perps) — so the resolutions and pagination are
 * Binance's, the WebSocket is Aster's. Without this entry Aster charts would
 * fall back to the Binance handler and tick with Binance's prices.
 */
const config: ExchangeConfig = {
  name: 'aster',
  displayName: 'Aster',
  supportedResolutions: [...binanceHandler.config.supportedResolutions],
  resolutionMap: binanceHandler.config.resolutionMap,
  maxLimit: 1500,
  websocketUrls: {
    spot: isAsterTestnet()
      ? 'wss://sstream.asterdex-testnet.com/ws'
      : 'wss://sstream.asterdex.com/ws',
    usdm: isAsterTestnet()
      ? 'wss://fstream.asterdex-testnet.com/ws'
      : 'wss://fstream.asterdex.com/ws',
  },
};

const subscriptions: Record<string, WebSocket> = {};

const subscribe = async (
  symbolInfo: LibrarySymbolInfo,
  resolution: ResolutionString,
  onTick: SubscribeBarsCallback,
  listenerGuid: string
): Promise<void> => {
  try {
    const interval = config.resolutionMap[resolution] || '1m';
    const market = `${symbolInfo.exchange ?? ''}`.toLowerCase().includes('usdm')
      ? 'usdm'
      : 'spot';
    const ws = new WebSocket(
      `${config.websocketUrls?.[market]}/${symbolInfo.name.toLowerCase()}@kline_${interval}`
    );
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.k) {
          const kline = data.k;
          const bar: Bar = {
            time: kline.t,
            open: parseFloat(kline.o),
            high: parseFloat(kline.h),
            low: parseFloat(kline.l),
            close: parseFloat(kline.c),
            volume: parseFloat(kline.v),
          };
          onTick(bar);
        }
      } catch (error) {
        console.error('Error parsing Aster WebSocket message:', error);
      }
    };
    ws.onerror = (error) => {
      console.error('Aster WebSocket error:', error);
    };
    subscriptions[listenerGuid] = ws;
  } catch (error) {
    console.error('Error creating Aster WebSocket connection:', error);
  }
};

const unsubscribe = (listenerGuid: string): void => {
  const ws = subscriptions[listenerGuid];
  if (ws) {
    ws.close();
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete subscriptions[listenerGuid];
  }
};

export const asterHandler: ExchangeHandler = {
  config,
  paginationLogic: binanceHandler.paginationLogic,
  subscribe,
  unsubscribe,
};
