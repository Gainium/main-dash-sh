import { ExchangeEnum, tvToExchangeIntervalMap } from '@/types';
import Candles from '@/utils/candles';
import type {
  Bar,
  PeriodParams,
  ResolutionString,
} from 'public/static/charting_library/charting_library';

const loadFn = (
  exchange: ExchangeEnum,
  updateProgress?: (value: number, text: string, step?: number) => void,
  handleErrorByCandles?: (msg: string) => void
): {
  load: (
    name: string,
    baseAsset: string,
    quoteAsset: string,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    ex?: ExchangeEnum,
    index?: number,
    total?: number
  ) => Promise<Bar[]>;
  stop: () => void;
} => {
  // One candle loader per exchange: the bot's, plus any exchange an
  // indicator reads from (spec 419), which the engine passes as `ex`.
  const instances = new Map<ExchangeEnum, Candles>([
    [exchange, new Candles(exchange)],
  ]);
  const instanceFor = (ex?: ExchangeEnum) => {
    const key = ex ?? exchange;
    let found = instances.get(key);
    if (!found) {
      found = new Candles(key);
      instances.set(key, found);
    }
    return found;
  };
  return {
    load: async (
      name: string,
      baseAsset: string,
      quoteAsset: string,
      resolution: ResolutionString,
      periodParams: PeriodParams,
      ex?: ExchangeEnum,
      index?: number,
      total?: number
    ) =>
      instanceFor(ex).getCandles({
        symbol: name,
        period: periodParams,
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        interval: tvToExchangeIntervalMap[resolution],
        baseAsset,
        quoteAsset,
        updateProgress,
        index,
        total,
        handleErrorByCandles,
        backtest: true,
      }),
    stop: () => {
      instances.forEach((instance) => {
        instance.stop = true;
      });
    },
  };
};

export default loadFn;
