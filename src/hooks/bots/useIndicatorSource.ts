import { useContext, useMemo } from 'react';
import { useStore } from 'zustand';
import {
  useOptionalBotFormStoreApi,
  useOptionalBotFormUpdate,
} from '@/contexts/bots/form/BotFormProvider';
import { EMPTY_BOT_FORM_STORE } from '@/contexts/bots/form/botFormStore';
import { BotFormQueryContext } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import {
  BotTypesEnum,
  type DCABotSettings,
  type ExchangeEnum,
} from '@/types';
import type { IndicatorConfig } from '@/types/indicators';
import {
  indicatorSourceAllowed,
  normalizeIndicatorSource,
  type IndicatorSource,
} from '@/utils/indicators/indicatorSource';
import { removePaperPrefix } from '@/utils/exchangeUtils';

export type IndicatorSourceEditor = {
  /** The bot's real exchange (paper mapped to real). */
  botExchange: ExchangeEnum | undefined;
  botSymbols: string[];
  allowed: (indicator: IndicatorConfig) => boolean;
  /** Set (or clear, with `null`) an indicator's data source. */
  set: (indicator: IndicatorConfig, source: IndicatorSource | null) => void;
};

type Section = Partial<DCABotSettings> | undefined;

const sectionOf = (
  formData: { type?: BotTypesEnum; dca?: unknown; combo?: unknown }
): Section =>
  (formData.type === BotTypesEnum.combo
    ? formData.combo
    : formData.type === BotTypesEnum.grid
      ? undefined
      : formData.dca) as Section;

/**
 * Data source of an indicator condition (spec 419), from any bot-form
 * section. `undefined` outside a bot form or on a grid bot: the row then
 * offers no source picker.
 */
export function useIndicatorSource(): IndicatorSourceEditor | undefined {
  const store = useOptionalBotFormStoreApi();
  const updateFormData = useOptionalBotFormUpdate();
  const query = useContext(BotFormQueryContext);
  const section = useStore(store ?? EMPTY_BOT_FORM_STORE, (s) =>
    sectionOf(s.formData)
  );
  const provider = query?.currentExchange?.provider as ExchangeEnum | undefined;

  return useMemo(() => {
    if (!store || !updateFormData || !section) return undefined;
    const botExchange = provider ? removePaperPrefix(provider) : undefined;
    const botSymbols = ((section as { pair?: string[] }).pair ?? []) as string[];
    return {
      botExchange,
      botSymbols,
      allowed: (indicator) => indicatorSourceAllowed(indicator, section),
      set: (indicator, source) => {
        const current = sectionOf(store.getState().formData);
        const indicators = (current?.indicators ?? []) as IndicatorConfig[];
        const next = normalizeIndicatorSource(source, {
          exchange: botExchange,
          symbols: botSymbols,
        });
        updateFormData(
          'indicators',
          indicators.map((i) => {
            if (i.uuid !== indicator.uuid) return i;
            const { sourceSymbol: _s, sourceExchange: _e, ...rest } = i;
            return next ? { ...rest, ...next } : rest;
          })
        );
      },
    };
  }, [store, updateFormData, section, provider]);
}
