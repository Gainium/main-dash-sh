import {
  useBotFormActions,
  useBotFormSelector,
} from '@/contexts/bots/form/BotFormProvider';
import { CloseDCATypeEnum, OrderTypeEnum } from '@/types';
import {
  EXECUTION_MODE_DEFAULTS,
  resolveLegacyExecution,
  type ExecutionStage,
  type OrderExecution,
} from '@/types/orderExecution';
import { useCallback, useMemo } from 'react';

type FormStage = 'entry' | 'dca' | 'tp' | 'sl';

const FIELD = {
  entry: 'entryExecution',
  dca: 'dcaExecution',
  tp: 'tpExecution',
  sl: 'slExecution',
} as const;

/**
 * Read/write the execution of one stage of the bot form.
 *
 * A bot saved before the field existed shows what its legacy fields actually
 * do. Writing also keeps those legacy fields in step, so an engine that does
 * not read the new field yet still gets the closest equivalent.
 */
export const useExitExecution = (
  stage: FormStage,
  isCombo: boolean
): [OrderExecution, (next: OrderExecution) => void] => {
  const { updateFormData } = useBotFormActions();
  const stored = useBotFormSelector(FIELD[stage]);
  const closeOrderType = useBotFormSelector('closeOrderType');
  const comboTpLimit = useBotFormSelector('comboTpLimit');
  const comboSlLimit = useBotFormSelector('comboSlLimit');
  const limitTimeout = useBotFormSelector('limitTimeout');
  const useLimitTimeout = useBotFormSelector('useLimitTimeout');
  const closeDealType = useBotFormSelector('closeDealType');
  const startOrderType = useBotFormSelector('startOrderType');
  const notUseLimitReposition = useBotFormSelector('notUseLimitReposition');
  const dcaByMarket = useBotFormSelector('dcaByMarket');
  const tpCondition = useBotFormSelector('dealCloseCondition');
  const slCondition = useBotFormSelector('dealCloseConditionSL');
  const dcaCondition = useBotFormSelector('dcaCondition');
  // Trailing take profit / stop loss keep their own stored fields: the Trailing
  // tab reads and writes them, so existing bots open on it unchanged.
  const trailingTp = useBotFormSelector('trailingTp');
  const trailingTpPerc = useBotFormSelector('trailingTpPerc');
  const trailingSl = useBotFormSelector('trailingSl');
  const legacyTrailing =
    (stage === 'tp' && !!trailingTp) || (stage === 'sl' && !!trailingSl);
  // Which old field holds the behaviour (checked against the engine):
  // - indicator / webhook take profits close through closeDealType;
  // - indicator stop losses close through closeDealType (webhook and ATR
  //   stop losses are always market);
  // - indicator DCA orders are always market.
  const legacyStage: ExecutionStage =
    (stage === 'tp' &&
      !isCombo &&
      (tpCondition === 'techInd' || tpCondition === 'webhook')) ||
    (stage === 'sl' && !isCombo && slCondition === 'techInd')
      ? 'close'
      : stage;
  const legacyAlwaysMarket =
    (stage === 'dca' && dcaCondition === 'indicators') ||
    (stage === 'sl' &&
      !isCombo &&
      (slCondition === 'webhook' || slCondition === 'dynamicAr'));

  const resolved = useMemo<OrderExecution>(
    () =>
      stored ??
      (legacyAlwaysMarket
        ? EXECUTION_MODE_DEFAULTS.market
        : resolveLegacyExecution(
            legacyStage,
            {
              closeOrderType,
              closeDealType,
              comboTpLimit,
              comboSlLimit,
              limitTimeout,
              useLimitTimeout,
              startOrderType,
              notUseLimitReposition,
              dcaByMarket,
            },
            isCombo
          )),
    [
      stored,
      legacyAlwaysMarket,
      legacyStage,
      closeOrderType,
      closeDealType,
      comboTpLimit,
      comboSlLimit,
      limitTimeout,
      useLimitTimeout,
      startOrderType,
      notUseLimitReposition,
      dcaByMarket,
      isCombo,
    ]
  );
  // The stored execution keeps how the close is sent; trailing itself is read
  // from trailingTp / trailingSl (the fields the engine and the API use).
  const value = useMemo<OrderExecution>(
    () =>
      stage === 'tp' || stage === 'sl'
        ? {
            // A trailing close was never a resting limit: the engine sends it
            // at market, so an old LIMIT close type reads as market here.
            ...(legacyTrailing && resolved.mode === 'limit'
              ? EXECUTION_MODE_DEFAULTS.market
              : resolved),
            trail: legacyTrailing,
            ...(stage === 'tp' && legacyTrailing
              ? { trailPerc: Number(trailingTpPerc) || 1 }
              : {}),
          }
        : resolved,
    [stage, legacyTrailing, resolved, trailingTpPerc]
  );

  const setValue = useCallback(
    (next: OrderExecution) => {
      // A trailing close is sent by the bot when price turns: never a
      // resting limit, so the legacy close type stays market unless chasing.
      const isMarket =
        next.mode === 'market' || (!!next.trail && next.mode !== 'chase');
      let storedNext: OrderExecution = next;
      if (stage === 'tp' || stage === 'sl') {
        const trailing = !!next.trail;
        if (stage === 'tp') {
          updateFormData('trailingTp', trailing);
          if (trailing) {
            updateFormData('trailingTpPerc', String(next.trailPerc ?? 1));
          }
        } else {
          updateFormData('trailingSl', trailing);
          if (trailing) {
            updateFormData('moveSL', false);
          }
        }
        // Keep the trailing keys out of tpExecution / slExecution.
        const { trail, trailPerc, trailExpireMin, trailOnExpire, ...rest } =
          next;
        void trail;
        void trailPerc;
        void trailExpireMin;
        void trailOnExpire;
        storedNext = rest;
      }
      updateFormData(FIELD[stage], storedNext);
      switch (stage) {
        case 'entry': {
          updateFormData(
            'startOrderType',
            isMarket ? OrderTypeEnum.market : OrderTypeEnum.limit
          );
          updateFormData('notUseLimitReposition', next.mode === 'limit');
          const timeout = next.timeoutSec ?? 0;
          updateFormData('useLimitTimeout', !isMarket && timeout > 0);
          updateFormData('limitTimeout', timeout > 0 ? String(timeout) : '0');
          return;
        }
        case 'dca':
          updateFormData('dcaByMarket', isMarket);
          return;
        case 'tp':
          if (isCombo) {
            updateFormData('comboTpLimit', !isMarket);
          } else if (legacyStage === 'close') {
            updateFormData(
              'closeDealType',
              isMarket
                ? CloseDCATypeEnum.closeByMarket
                : CloseDCATypeEnum.closeByLimit
            );
          } else {
            updateFormData(
              'closeOrderType',
              isMarket ? OrderTypeEnum.market : OrderTypeEnum.limit
            );
          }
          return;
        case 'sl':
          if (isCombo) {
            updateFormData('comboSlLimit', !isMarket);
          } else if (legacyStage === 'close') {
            updateFormData(
              'closeDealType',
              isMarket
                ? CloseDCATypeEnum.closeByMarket
                : CloseDCATypeEnum.closeByLimit
            );
          }
          return;
        default:
      }
    },
    [stage, isCombo, legacyStage, updateFormData]
  );

  return [value, setValue];
};
