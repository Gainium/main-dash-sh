import type { IndicatorConfig } from '@/types/indicators/indicators';
import {
  BBCrossingEnum,
  BotStartTypeEnum,
  CloseConditionEnum,
  DCAConditionEnum,
  ECDTriggerEnum,
  IndicatorAction,
  IndicatorEnum,
  IndicatorSection,
  IndicatorStartConditionEnum,
  ADXModeEnum,
  KDJCompareToEnum,
  MAEnum,
  OBFVGRefEnum,
  OBFVGValueEnum,
  PCConditionEnum,
  ppValueEnum,
  RangeType,
  rsiValue2Enum,
  ScaleDcaTypeEnum,
  SessionRuleEnum,
  SRCrossingEnum,
  StartConditionEnum,
  STConditionEnum,
  StochRangeEnum,
  StrategyEnum,
  TrendFilterOperatorEnum,
  tvIntervalMap,
  type ChartIndicatorConfig,
  type ChartIndicatorsConfig,
  type DCABotSettings,
} from '@/types';
import { resolveSmoothingCompare } from '@/utils/indicators/smoothing';

// Type definitions for chart indicators based on old dashboard format
/* export interface ChartIndicatorConfig {
  length: number;
  upperLimit?: number;
  lowerLimit?: number;
  type: string;
  uuid: string;
  signal?: string;
  condition?: string;
  maType?: string;
  valueInsteadof?: number;
  stochSmoothK?: number;
  stochSmoothD?: number;
  stochRSI?: number;
  leftBars?: number;
  rightBars?: number;
  basePeriods?: number;
  pumpPeriods?: number;
  pump?: number;
  baseCrack?: number;
  psarStart?: number;
  psarInc?: number;
  psarMax?: number;
  stochRange?: string;
  voShort?: number;
  voLong?: number;
  uoFast?: number;
  uoMiddle?: number;
  uoSlow?: number;
  momSource?: string;
  bbwpLookback?: number;
  ecdTrigger?: string;
  xOscillator1?: string;
  xOscillator2?: string;
  xOscillator2length?: number;
  xOscillator2Interval?: string;
  xOscillator1voLong?: number;
  xOscillator1voShort?: number;
  xOscillator2voLong?: number;
  xOscillator2voShort?: number;
  percentile?: boolean;
  percentileLookback?: number;
  percentilePercentage?: number;
  percentileCondition?: string;
  mar1length?: number;
  mar1type?: string;
  mar2length?: number;
  mar2type?: string;
  bbwMult?: number;
  bbwMa?: string;
  bbwMaLength?: number;
  kcMa?: string;
  kcRange?: string;
  kcRangeLength?: number;
  macdFast?: number;
  macdSlow?: number;
  macdMaSource?: string;
  macdMaSignal?: string;
  divOscillators?: string[];
  divType?: string;
  divMinCount?: number;
  trendFilter?: boolean;
  trendFilterLookback?: number;
  trendFilterValue?: number;
  trendFilterType?: string;
  factor?: number;
  atrLength?: number;
  athLookback?: number;
  pcUp?: string;
  pcDown?: string;
  pcCondition?: string;
  pcValue?: string;
  ppHighLeft?: number;
  ppHighRight?: number;
  ppLowLeft?: number;
  ppLowRight?: number;
  ppMult?: number;
  showHH?: boolean;
  showLH?: boolean;
  showHL?: boolean;
  showLL?: boolean;
  showSBullBoS?: boolean;
  showSBullCHoCH?: boolean;
  showSBearBoS?: boolean;
  showSBearCHoCH?: boolean;
  showIBullBoS?: boolean;
  showIBullCHoCH?: boolean;
  showIBearBoS?: boolean;
  showIBearCHoCH?: boolean;
  showBullMarket?: boolean;
  showBearMarket?: boolean;
  showSl?: boolean;
  showWl?: boolean;
  showSh?: boolean;
  showWh?: boolean;
  showUpper?: boolean;
  showMiddle?: boolean;
  showLower?: boolean;
  showUp?: boolean;
  showDown?: boolean;
  showSupport?: boolean;
  showResistance?: boolean;
  showBearishFVG?: boolean;
  showBullishFVG?: boolean;
  [key: string]: unknown;
}

export type ChartIndicators = ChartIndicatorConfig[]; */

/* const NUMBER_FALLBACKS: Partial<Record<IndicatorEnum, number>> = {
  [IndicatorEnum.rsi]: 14,
  [IndicatorEnum.macd]: 12,
  [IndicatorEnum.stoch]: 14,
  [IndicatorEnum.stochRSI]: 14,
  [IndicatorEnum.bb]: 20,
  [IndicatorEnum.ma]: 20,
  [IndicatorEnum.psar]: 14,
  [IndicatorEnum.atr]: 14,
  [IndicatorEnum.cci]: 20,
  [IndicatorEnum.uo]: 7,
  [IndicatorEnum.mom]: 10,
  [IndicatorEnum.obfvg]: 5,
  [IndicatorEnum.vo]: 10,
}; */

/* const toNumber = (value: unknown, fallback = 0): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}; */

/* const resolveDefaultLength = (type: IndicatorEnum): number =>
  NUMBER_FALLBACKS[type] ?? 14;

const normalizePercentileValue = (value: unknown): number | undefined => {
  const numeric = toNumber(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : undefined;
};

const coerceBoolean = (value: unknown, fallback = false): boolean => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on'].includes(normalized)) {
      return true;
    }
    if (['false', '0', 'no', 'n', 'off'].includes(normalized)) {
      return false;
    }
  }
  return fallback;
}; */

/**
 * The form indicators the chart should show for the current settings (their
 * group is in use and the bot acts on their action), before the timeframe
 * filter. The chart follows these indicators' timeframe.
 */
export function selectActiveChartIndicators(
  indicators: IndicatorConfig[],
  context: ChartIndicatorsContext
): IndicatorConfig[] {
  if (!Array.isArray(indicators) || indicators.length === 0) {
    return [];
  }

  const {
    useCloseIndicators,
    indicatorGroupsToUse,
    useStartDealIndicators,
    useStartDCAIndicators,
    useStopBotIndicators,
    useStartBotIndicators,
    useRiskRewardIndicators,
  } = context;

  const active = indicators
    // A condition reading another pair (spec 419) is not drawn: the chart
    // computes studies on the candles it shows, which are the bot's pair.
    .filter((i) => !i.sourceSymbol)
    .filter(
      (i) =>
        !i.groupId || (i.groupId && indicatorGroupsToUse.includes(i.groupId))
    )
    .filter((i) => {
      const filter: string[] = [];
      if (useCloseIndicators) {
        filter.push(IndicatorAction.closeDeal);
      }
      if (useStartDealIndicators) {
        filter.push(IndicatorAction.startDeal);
      }
      if (useStartDCAIndicators) {
        filter.push(IndicatorAction.startDca);
      }
      if (useStopBotIndicators) {
        filter.push(IndicatorAction.stopBot);
      }
      if (useStartBotIndicators) {
        filter.push(IndicatorAction.startBot);
      }
      if (useRiskRewardIndicators) {
        filter.push(IndicatorAction.riskReward);
      }
      return filter.includes(i.indicatorAction);
    });
  return dedupeChartIndicators(active, context);
}

/**
 * Identity of an indicator on the chart: everything the chart draws for it,
 * but not which bot section it came from. Two indicators with the same key
 * (e.g. the same RSI as a deal start and as a DCA condition) are one study on
 * the chart. Editing one so it draws differently splits them again — no
 * stored id to keep in sync. `null` when the indicator draws nothing.
 */
export function chartIndicatorKey(
  indicator: IndicatorConfig,
  context: ChartIndicatorsContext
): string | null {
  const config = buildChartIndicator(indicator, context);
  return config ? chartConfigKey(config) : null;
}

const chartConfigKey = (config: ChartIndicatorConfig): string => {
  const { uuid: _uuid, ...drawn } = config;
  return JSON.stringify(
    Object.keys(drawn)
      .sort()
      .filter((k) => drawn[k as keyof typeof drawn] !== undefined)
      .map((k) => [k, drawn[k as keyof typeof drawn]])
  );
};

/**
 * One indicator per chart identity (`chartIndicatorKey`), the first one kept.
 * An identity is hidden when ANY of its copies is hidden (`hideOnChart`), so
 * hiding it from either section hides the study.
 */
function dedupeChartIndicators(
  indicators: IndicatorConfig[],
  context: ChartIndicatorsContext
): IndicatorConfig[] {
  const keyed = indicators.map((indicator) => ({
    indicator,
    key: chartIndicatorKey(indicator, context) ?? `uuid:${indicator.uuid}`,
  }));
  const hidden = new Set(
    keyed.filter(({ indicator }) => indicator.hideOnChart).map(({ key }) => key)
  );
  const seen = new Set<string>();
  return keyed
    .filter(({ key }) => {
      if (hidden.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(({ indicator }) => indicator);
}

/**
 * The uuids of every indicator that is the same chart study as `uuid`
 * (`chartIndicatorKey`), itself included. The hide-on-chart toggle applies
 * to all of them, so each section's row shows the same state.
 */
export function sameChartIndicatorUuids(
  indicators: IndicatorConfig[],
  uuid: string,
  context: ChartIndicatorsContext
): string[] {
  const target = indicators.find((i) => i.uuid === uuid);
  if (!target) return [];
  const key = chartIndicatorKey(target, context);
  if (key === null) return [uuid];
  return indicators
    .filter((i) => i.uuid === uuid || chartIndicatorKey(i, context) === key)
    .map((i) => i.uuid);
}

/**
 * Converts DCA form indicators to chart-compatible format
 * Based on the old dashboard's chartIndicators computation pattern
 */
export function convertIndicatorConfigsToChart(
  indicators: IndicatorConfig[],
  context: ChartIndicatorsContext
): ChartIndicatorsConfig {
  const { chartInterval } = context;
  return selectActiveChartIndicators(indicators, context)
    .filter(
      (i) =>
        // An in/out session is a time window, not a series computed on a
        // timeframe: it applies to every chart resolution. Price levels are
        // read from candles of the indicator's own interval.
        (i.type === IndicatorEnum.session &&
          i.sessionRule !== SessionRuleEnum.levels) ||
        tvIntervalMap[i.indicatorInterval] === chartInterval ||
        // The comparison MA only exists when the reference is another MA — with
        // "Current price" the stored `maCrossingInterval` is inert (it keeps
        // whatever default it was seeded with), so it must not drag the
        // indicator onto that timeframe's chart. Same gate as the crossing
        // indicator emitted below.
        (i.type === IndicatorEnum.ma &&
          i.maCrossingValue &&
          i.maCrossingValue !== MAEnum.price &&
          i.maCrossingInterval &&
          tvIntervalMap[i.maCrossingInterval] === chartInterval) ||
        (i.type === IndicatorEnum.xo &&
          i.xOscillator2Interval &&
          tvIntervalMap[i.xOscillator2Interval] === chartInterval)
    )
    .flatMap((indicator) => {
      const primary = buildChartIndicator(indicator, context);
      if (!primary) return [];

      const results: ChartIndicatorConfig[] = [primary];

      // When an MA condition compares against another MA (not price),
      // emit a second chart indicator for the comparison MA
      if (
        indicator.type === IndicatorEnum.ma &&
        indicator.maCrossingValue &&
        indicator.maCrossingValue !== MAEnum.price
      ) {
        const crossingIndicator: ChartIndicatorConfig = {
          ...primary,
          uuid: `${primary.uuid}_crossing`,
          length: indicator.maCrossingLength ?? 50,
          maType: indicator.maCrossingValue,
          // The comparison MA has no threshold lines of its own
          upperLimit: undefined,
          lowerLimit: undefined,
        };
        results.push(crossingIndicator);
      }

      return results;
    })
    // Two different MA conditions can share one comparison MA.
    .filter(
      (config, index, all) =>
        all.findIndex((c) => chartConfigKey(c) === chartConfigKey(config)) ===
        index
    );
}

export const convertDcaIndicatorsToChart = convertIndicatorConfigsToChart;

export type ChartIndicatorsContext = {
  scaleAr: boolean;
  tpAr: boolean;
  slAr: boolean;
  chartInterval: string;
  strategy: StrategyEnum;
  indicatorGroupsToUse: string[];
  useCloseIndicators: boolean;
  useStartDealIndicators: boolean;
  useStartDCAIndicators: boolean;
  useStopBotIndicators: boolean;
  useStartBotIndicators: boolean;
  useRiskRewardIndicators: boolean;
};

/**
 * The chart context for a saved bot's settings (a bot, or the settings a
 * backtest ran with): which indicator groups and actions the bot acts on.
 * `chartInterval` is the chart's own and is left to the caller.
 */
export function chartIndicatorsContextFromSettings(
  settings: DCABotSettings
): Omit<ChartIndicatorsContext, 'chartInterval'> {
  const scaleAr =
    (settings.dcaCondition === DCAConditionEnum.percentage ||
      !settings.dcaCondition) &&
    [ScaleDcaTypeEnum.adr, ScaleDcaTypeEnum.atr].includes(
      settings.scaleDcaType ?? ScaleDcaTypeEnum.percentage
    ) &&
    !!settings.useDca;
  const tpAr =
    settings.dealCloseCondition === CloseConditionEnum.dynamicAr &&
    !!settings.useTp;
  const slAr =
    settings.dealCloseConditionSL === CloseConditionEnum.dynamicAr &&
    !!settings.useSl;
  const indicators = settings.indicators ?? [];
  return {
    scaleAr,
    tpAr,
    slAr,
    strategy: settings.strategy,
    indicatorGroupsToUse: (settings.indicatorGroups ?? [])
      .filter((ig) => indicators.some((i) => i.groupId === ig.id))
      .map((ig) => ig.id),
    useCloseIndicators:
      (settings.dealCloseCondition === CloseConditionEnum.techInd &&
        (!settings.useRiskReward ||
          (settings.useRiskReward && !settings.riskUseTpRatio))) ||
      (settings.dealCloseConditionSL === CloseConditionEnum.techInd &&
        !settings.useRiskReward) ||
      tpAr ||
      slAr,
    useStartDealIndicators: settings.startCondition === StartConditionEnum.ti,
    useStartDCAIndicators:
      (settings.dcaCondition === DCAConditionEnum.indicators &&
        !!settings.useDca) ||
      scaleAr,
    useStopBotIndicators:
      settings.botStart === BotStartTypeEnum.indicators &&
      !!settings.useBotController,
    useStartBotIndicators:
      settings.botActualStart === BotStartTypeEnum.indicators &&
      !!settings.useBotController,
    useRiskRewardIndicators: !!settings.useRiskReward,
  };
}

/**
 * The open edge of a one-sided threshold band.
 *
 * `greater than X` is satisfied by every value above X, and `less than X` by
 * every value below it, so the shaded band has to run off the top (or bottom)
 * of the pane. This anchors that open end somewhere no indicator's values can
 * reach — it is a drawing device, not a claim about any indicator's range,
 * which is why it is the same number for every type. Bounding it to a nominal
 * `0 … 100` instead truncates the fill exactly where the condition is
 * satisfied hardest: %B goes below 0 on any close under the lower band, and
 * ATR/ADR are quoted in price units and sit far above 100.
 *
 * Finite on purpose — `Infinity` does not survive serialisation into the
 * `upperLimit.value` / `lowerLimit.value` study overrides. Same sentinel the
 * legacy dashboard uses.
 */
const OPEN_BAND_EDGE = 1e6;

// Combined Ratings' default check level (catalog `checkLevel`).
const TV_DEFAULT_CHECK_LEVEL = 15;

// "between" draws the band from its two bounds (ATH values are negative).
const betweenBand = (
  i: IndicatorConfig
): { upper: number; lower: number } | undefined => {
  const sign = (v: number) => (i.type === IndicatorEnum.ath ? -Math.abs(v) : v);
  const a = parseFloat(i.indicatorValue ?? '');
  const b = parseFloat(i.indicatorValue2 ?? '');
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return undefined;
  }
  return {
    upper: Math.max(sign(a), sign(b)),
    lower: Math.min(sign(a), sign(b)),
  };
};

function buildChartIndicator(
  i: IndicatorConfig,
  context: ChartIndicatorsContext
): ChartIndicatorConfig | null {
  const { scaleAr, tpAr, slAr, chartInterval, strategy } = context;
  // Oscillator Crossover: the chart at the primary interval draws both
  // oscillators (the second one computed on its own interval when that
  // differs); a chart at only the second interval draws the second one.
  const xoSecondInterval = i.xOscillator2Interval ?? i.indicatorInterval;
  const xoPrimaryOnChart =
    i.type === IndicatorEnum.xo &&
    tvIntervalMap[i.indicatorInterval] === chartInterval;
  const showXo =
    i.type === IndicatorEnum.xo &&
    (xoPrimaryOnChart || tvIntervalMap[xoSecondInterval] === chartInterval);
  // An indicator tested against its own smoothed line has no value threshold,
  // so there is no band to shade (the smoothed line itself is drawn instead).
  // Neither has a VWAP (the close against a line of the study), an ADX in
  // DMI mode (+DI against −DI), nor the types whose condition reads no value
  // (Candle Colour, Order Blocks, Squeeze Momentum, On-Balance Volume — which
  // is compared with its own average).
  const comparesSmoothedLine =
    resolveSmoothingCompare(i) === 'line' ||
    i.type === IndicatorEnum.vwap ||
    i.type === IndicatorEnum.candle ||
    i.type === IndicatorEnum.ob ||
    i.type === IndicatorEnum.sqz ||
    i.type === IndicatorEnum.obv ||
    (i.type === IndicatorEnum.adx && i.adxMode === ADXModeEnum.dmi);
  // KDJ shades Stochastic's zones (Anywhere when unset) or, against a custom
  // value, marks that value.
  const isKdj = i.type === IndicatorEnum.kdj;
  const stochLike =
    isKdj ||
    [IndicatorEnum.stoch, IndicatorEnum.stochRSI].includes(i.type);
  const stochCustom = isKdj
    ? i.kdjCompareTo === KDJCompareToEnum.custom
    : i.rsiValue2 === rsiValue2Enum.custom;
  const stochRange = isKdj
    ? (i.stochRange ?? StochRangeEnum.none)
    : i.stochRange;
  const stochCustomValue = isKdj
    ? parseFloat(i.indicatorValue ?? '')
    : i.valueInsteadof;
  const chartIndicator: ChartIndicatorConfig = {
    // Combined Ratings has no length; its study's level travels here. An
    // unset level is the form's default (15), as the bot will save it.
    length:
      (i.type !== IndicatorEnum.tv
        ? i.indicatorLength
        : (i.checkLevel ?? TV_DEFAULT_CHECK_LEVEL)) ?? 1,
    upperLimit:
      i.indicatorAction === IndicatorAction.riskReward ||
      (i.indicatorAction === IndicatorAction.startDca && scaleAr) ||
      (i.indicatorAction === IndicatorAction.closeDeal &&
        i.section !== IndicatorSection.sl &&
        tpAr) ||
      (i.indicatorAction === IndicatorAction.closeDeal &&
        i.section === IndicatorSection.sl &&
        slAr)
        ? undefined
        : i.percentile || comparesSmoothedLine
          ? undefined
          : stochLike
            ? !stochCustom
              ? stochRange === StochRangeEnum.lower
                ? +(i.stochUpper ?? '20')
                : stochRange === StochRangeEnum.none
                  ? undefined
                  : stochRange === StochRangeEnum.upper
                    ? 100
                    : +(i.stochUpper ?? '80')
              : stochCustomValue
            : i.indicatorCondition === IndicatorStartConditionEnum.bw
              ? betweenBand(i)?.upper
              : i.indicatorCondition === IndicatorStartConditionEnum.gt
                ? i.type === IndicatorEnum.ath
                  ? 0
                  : OPEN_BAND_EDGE
                : i.indicatorValue
                  ? i.type === IndicatorEnum.ath
                    ? Math.abs(parseFloat(i.indicatorValue)) * -1
                    : parseFloat(i.indicatorValue)
                  : undefined,
    lowerLimit:
      i.indicatorAction === IndicatorAction.riskReward ||
      (i.indicatorAction === IndicatorAction.startDca && scaleAr) ||
      (i.indicatorAction === IndicatorAction.closeDeal &&
        i.section !== IndicatorSection.sl &&
        tpAr) ||
      (i.indicatorAction === IndicatorAction.closeDeal &&
        i.section === IndicatorSection.sl &&
        slAr)
        ? undefined
        : i.percentile || comparesSmoothedLine
          ? undefined
          : stochLike
            ? !stochCustom
              ? stochRange === StochRangeEnum.upper
                ? +(i.stochLower ?? '80')
                : stochRange === StochRangeEnum.none
                  ? undefined
                  : stochRange === StochRangeEnum.lower
                    ? 0
                    : +(i.stochLower ?? '20')
              : undefined
            : i.indicatorCondition === IndicatorStartConditionEnum.bw
              ? betweenBand(i)?.lower
              : i.indicatorCondition === IndicatorStartConditionEnum.gt
                ? i.indicatorValue
                  ? i.type === IndicatorEnum.ath
                    ? Math.abs(parseFloat(i.indicatorValue)) * -1
                    : parseFloat(i.indicatorValue)
                  : undefined
                : i.indicatorCondition === IndicatorStartConditionEnum.lt
                  ? i.type === IndicatorEnum.ath
                    ? -100
                    : -OPEN_BAND_EDGE
                  : undefined,
    type: i.type,
    maType: i.maType,
    uuid: i.uuid,
    signal: i.signal,
    condition: i.condition,
    stochSmoothK: +(i.stochSmoothK ?? '3'),
    stochSmoothD: +(i.stochSmoothD ?? '1'),
    stochRSI: +(i.stochRSI ?? '14'),
    leftBars: +(i.leftBars ?? '15'),
    rightBars: +(i.rightBars ?? '15'),
    basePeriods: +(i.basePeriods ?? '36'),
    pumpPeriods: +(i.pumpPeriods ?? '8'),
    pump: +(i.pump ?? '3'),
    baseCrack: +(i.baseCrack ?? '3'),
    psarStart: +(i.psarStart ?? '0.02'),
    psarInc: +(i.psarInc ?? '0.02'),
    psarMax: +(i.psarMax ?? '0.2'),
    stochRange: i.stochRange,
    voShort: i.voShort ?? 5,
    voLong: i.voLong ?? 10,
    uoFast: i.uoFast ?? 7,
    uoMiddle: i.uoMiddle ?? 14,
    uoSlow: i.uoSlow ?? 28,
    momSource: i.momSource ?? 'close',
    bbwpLookback: i.bbwpLookback ?? 252,
    ecdTrigger: i.ecdTrigger ?? ECDTriggerEnum.both,
    xOscillator1:
      showXo && !xoPrimaryOnChart
        ? 'None'
        : (i.xOscillator1 ?? IndicatorEnum.rsi),
    xOscillator2: showXo ? (i.xOscillator2 ?? IndicatorEnum.mfi) : 'None',
    xOscillator2length: showXo ? (i.xOscillator2length ?? 14) : undefined,
    // set only when the second oscillator is computed off the chart's interval
    xOscillator2Interval:
      xoPrimaryOnChart && tvIntervalMap[xoSecondInterval] !== chartInterval
        ? xoSecondInterval
        : undefined,
    xOscillator2voLong: showXo ? (i.xOscillator2voLong ?? 10) : undefined,
    xOscillator2voShort: showXo ? (i.xOscillator2voShort ?? 5) : undefined,
    percentile: i.percentile,
    percentileLookback: i.percentileLookback,
    smoothing: i.smoothing,
    smoothingLength: i.smoothingLength,
    percentilePercentage: i.percentilePercentage,
    percentileCondition: i.indicatorCondition,
    mar1type: i.mar1type,
    mar1length: i.mar1length,
    mar2type: i.mar2type,
    mar2length: i.mar2length,
    bbwMa: i.bbwMa ?? MAEnum.sma,
    bbwMaLength: i.bbwMaLength ?? 20,
    bbwMult: i.bbwMult ?? 2,
    macdFast: i.macdFast ?? 12,
    macdSlow: i.macdSlow ?? 26,
    macdMaSource: i.macdMaSource ?? MAEnum.ema,
    macdMaSignal: i.macdMaSignal ?? MAEnum.ema,
    divOscillators: i.divOscillators,
    divType: i.divType,
    divMinCount: i.divMinCount,
    trendFilter: !!i.trendFilter,
    trendFilterLookback: i.trendFilterLookback ?? 10,
    trendFilterValue: i.trendFilterValue ?? 2,
    trendFilterType: i.trendFilterType ?? TrendFilterOperatorEnum.lower,
    factor: i.factor ?? 3,
    atrLength: i.atrLength ?? 10,
    pcUp: `${Math.abs(+(i.pcValue ?? '5'))}`,
    pcDown: `${Math.abs(+(i.pcValue ?? '5'))}`,
    pcCondition:
      +(i.pcValue ?? '5') > 0 ? PCConditionEnum.up : PCConditionEnum.down,
    pcCompare: i.pcCompare,
    pcValue2: i.pcValue2,
    ppHighLeft: +(i.ppHighLeft ?? 5),
    ppHighRight: +(i.ppHighRight ?? 5),
    ppLowLeft: +(i.ppLowLeft ?? 5),
    ppLowRight: +(i.ppLowRight ?? 5),
    ppMult: +(i.ppMult ?? 1),
    showHH: i.ppValue === ppValueEnum.anyH || i.ppValue === ppValueEnum.hh,
    showLH: i.ppValue === ppValueEnum.anyH || i.ppValue === ppValueEnum.lh,
    showHL: i.ppValue === ppValueEnum.anyL || i.ppValue === ppValueEnum.hl,
    showLL: i.ppValue === ppValueEnum.anyL || i.ppValue === ppValueEnum.ll,
    showBearMarket: i.ppValue === ppValueEnum.bearMarket,
    showBullMarket: i.ppValue === ppValueEnum.bullMarket,
    showIBearBoS:
      i.ppValue === ppValueEnum.iBearBoS ||
      i.ppValue === ppValueEnum.IanyBear ||
      i.ppValue === ppValueEnum.bearAnyBoS,
    showIBearCHoCH:
      i.ppValue === ppValueEnum.iBearCHoCH ||
      i.ppValue === ppValueEnum.IanyBear ||
      i.ppValue === ppValueEnum.bearAnyCHoCH,
    showIBullBoS:
      i.ppValue === ppValueEnum.iBullBoS ||
      i.ppValue === ppValueEnum.IanyBull ||
      i.ppValue === ppValueEnum.bullAnyBoS,
    showIBullCHoCH:
      i.ppValue === ppValueEnum.iBullCHoCH ||
      i.ppValue === ppValueEnum.IanyBull ||
      i.ppValue === ppValueEnum.bullAnyCHoCH,
    showSBearBoS:
      i.ppValue === ppValueEnum.sBearBoS ||
      i.ppValue === ppValueEnum.SanyBear ||
      i.ppValue === ppValueEnum.bearAnyBoS,
    showSBearCHoCH:
      i.ppValue === ppValueEnum.sBearCHoCH ||
      i.ppValue === ppValueEnum.SanyBear ||
      i.ppValue === ppValueEnum.bearAnyCHoCH,
    showSBullBoS:
      i.ppValue === ppValueEnum.sBullBoS ||
      i.ppValue === ppValueEnum.SanyBull ||
      i.ppValue === ppValueEnum.bullAnyBoS,
    showSBullCHoCH:
      i.ppValue === ppValueEnum.sBullCHoCH ||
      i.ppValue === ppValueEnum.SanyBull ||
      i.ppValue === ppValueEnum.bullAnyCHoCH,
    showSl: i.ppValue === ppValueEnum.sl || i.ppValue === ppValueEnum.anySWL,
    showWl: i.ppValue === ppValueEnum.wl || i.ppValue === ppValueEnum.anySWL,
    showSh: i.ppValue === ppValueEnum.sh || i.ppValue === ppValueEnum.anySWH,
    showWh: i.ppValue === ppValueEnum.wh || i.ppValue === ppValueEnum.anySWH,
    showResistance:
      (i.indicatorAction === IndicatorAction.riskReward &&
        i.srCrossingValue === SRCrossingEnum.resistance) ||
      i.indicatorAction !== IndicatorAction.riskReward,
    showSupport:
      (i.indicatorAction === IndicatorAction.riskReward &&
        i.srCrossingValue === SRCrossingEnum.support) ||
      i.indicatorAction !== IndicatorAction.riskReward,
    showUpper:
      (i.indicatorAction === IndicatorAction.riskReward &&
        i.bbCrossingValue === BBCrossingEnum.upper) ||
      i.indicatorAction !== IndicatorAction.riskReward,
    showMiddle:
      (i.indicatorAction === IndicatorAction.riskReward &&
        i.bbCrossingValue === BBCrossingEnum.middle) ||
      i.indicatorAction !== IndicatorAction.riskReward,
    showLower:
      (i.indicatorAction === IndicatorAction.riskReward &&
        i.bbCrossingValue === BBCrossingEnum.lower) ||
      i.indicatorAction !== IndicatorAction.riskReward,
    showUp:
      (i.indicatorAction === IndicatorAction.riskReward &&
        i.stCondition === STConditionEnum.up) ||
      i.indicatorAction !== IndicatorAction.riskReward,
    showDown:
      (i.indicatorAction === IndicatorAction.riskReward &&
        i.stCondition === STConditionEnum.down) ||
      i.indicatorAction !== IndicatorAction.riskReward,
    useCallback:
      i.indicatorAction === IndicatorAction.riskReward ||
      (i.indicatorAction === IndicatorAction.startDca && scaleAr) ||
      (i.indicatorAction === IndicatorAction.closeDeal &&
        i.section !== IndicatorSection.sl &&
        tpAr) ||
      (i.indicatorAction === IndicatorAction.closeDeal &&
        i.section === IndicatorSection.sl &&
        slAr),
    arPrice:
      ((i.indicatorAction === IndicatorAction.startDca && scaleAr) ||
        (i.indicatorAction === IndicatorAction.closeDeal &&
          i.section !== IndicatorSection.sl &&
          tpAr) ||
        (i.indicatorAction === IndicatorAction.closeDeal &&
          i.section === IndicatorSection.sl &&
          slAr)) &&
      [IndicatorEnum.atr, IndicatorEnum.adr].includes(i.type),
    arFactor:
      ((i.indicatorAction === IndicatorAction.startDca && scaleAr) ||
        (i.indicatorAction === IndicatorAction.closeDeal &&
          i.section !== IndicatorSection.sl &&
          tpAr) ||
        (i.indicatorAction === IndicatorAction.closeDeal &&
          i.section === IndicatorSection.sl &&
          slAr)) &&
      [IndicatorEnum.atr, IndicatorEnum.adr].includes(i.type)
        ? +(i.dynamicArFactor || '1') *
          (strategy === StrategyEnum.long ? -1 : 1) *
          (i.indicatorAction === IndicatorAction.closeDeal &&
          i.section !== IndicatorSection.sl
            ? -1
            : 1)
        : undefined,
    athLookback: i.athLookback ?? 100,
    kcMa: i.kcMa ?? MAEnum.ema,
    kcRange: i.kcRange ?? RangeType.atr,
    kcRangeLength: i.kcRangeLength ?? 20,
    obfvgValue: i.obfvgValue ?? OBFVGValueEnum.bullish,
    obfvgRef: i.obfvgRef ?? OBFVGRefEnum.middle,
    sessionDays: i.sessionDays,
    sessionRule: i.sessionRule,
    sessionStart: i.sessionStart,
    sessionEnd: i.sessionEnd,
    sessionTimezone: i.sessionTimezone,
    sessionLevelA: i.sessionLevelA,
    sessionLevelB: i.sessionLevelB,
    lwMaxDuration: +(i.lwMaxDuration ?? 2),
    lwThreshold: +(i.lwThreshold ?? 1000),
    oteLeftBars: +(i.oteLeftBars || 10),
    oteMinLegSize: +(i.oteMinLegSize || 1),
    oteLevel: +(i.oteLevel || 0.705),
    oteLeg: i.oteLeg,
    adxMode: i.adxMode,
    kdjLength: +(i.kdjLength || 9),
    kdjKSmooth: +(i.kdjKSmooth || 3),
    kdjDSmooth: +(i.kdjDSmooth || 3),
    kdjLine: i.kdjLine,
    kdjCompareTo: i.kdjCompareTo,
    vwapAnchor: i.vwapAnchor,
    vwapLine: i.vwapLine,
    vwapBandMultiplier: +(i.vwapBandMultiplier || 1),
    candleSource: i.candleSource,
    candleColor: i.candleColor,
    candleCount: +(i.candleCount || 1),
    candleTrigger: i.candleTrigger,
    obSwingLength: +(i.obSwingLength || 5),
    obSide: i.obSide,
    obLevel: i.obLevel,
    sqzLength: +(i.sqzLength || 20),
    sqzBBMult: +(i.sqzBBMult || 1.5),
    sqzKCLength: +(i.sqzKCLength || 20),
    sqzKCMult: +(i.sqzKCMult || 1.5),
    sqzSignal: i.sqzSignal,
    sqzMomentum: i.sqzMomentum,
    // as stored: the studies apply the defaults and draw nothing for a
    // setting the bot cannot build
    obvMaType: i.obvMaType,
    obvMaLength: i.obvMaLength,
    cmfLength: i.cmfLength,
    chopLength: i.chopLength,
    divPivotLeft: +(i.divPivotLeft || 3),
    divPivotRight: +(i.divPivotRight || 1),
    divRangeLower: +(i.divRangeLower || 1),
    divRangeUpper: +(i.divRangeUpper || 60),
    sessionLevelsActive: i.sessionLevelsActive,
  };

  return chartIndicator;
}

/**
 * Maps DCA indicator condition to chart signal format
 */

/**
 * Filters indicators based on current chart interval
 * Replicates old dashboard logic for interval-based filtering
 */
export function filterIndicatorsByInterval(
  indicators: ChartIndicatorsConfig,
  chartInterval: string
): ChartIndicatorsConfig {
  if (!chartInterval) return indicators;

  // For now, return all indicators - in the old dashboard this filtered by indicatorInterval
  // This would need to be expanded based on the indicator configuration structure
  return indicators;
}
