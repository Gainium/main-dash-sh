import type { BotPairSource } from '@/types/coinLists';
import { useEffect, useRef } from 'react';

import {
  useBotFormContext,
  useBotFormStoreApi,
  type BotFormMode,
} from '@/contexts/bots/form/BotFormProvider';
import {
  mapBotSettingsToFormData,
  type MapBotSettingsToFormDataResult,
} from '@/mappers/bots/dca/map-bot-settings-to-form-data';
import { BotTypesEnum, type BotVars, type DCABot } from '@/types';
import type { BotFormData } from '@/types/bots/form';
import type { VarBindingPath } from '../global-variables/useBotVarBinding';

export interface BotSettingsMapperContext {
  bot?: unknown;
  debug?: boolean;
}

export type BotSettingsMapperResult = Pick<
  MapBotSettingsToFormDataResult,
  'formData'
>;

export type BotSettingsMapper = (
  botType: BotTypesEnum,
  settings: unknown,
  context: BotSettingsMapperContext
) => BotSettingsMapperResult;

export interface UseBotFormInitializationOptions {
  botType: BotTypesEnum;
  mode: BotFormMode;
  bot?: unknown;
  botSettings?: unknown;
  mapper?: BotSettingsMapper;
  debug?: boolean;
  /**
   * Keep the provider's `initialFormData` / `initialBotVars` as the form state
   * and never map `bot` over them. For a form remounted with unsaved edits it
   * already holds (the hedge legs' tab-switch snapshot). Read once, on mount.
   */
  skipHydration?: boolean;
}

const defaultMapper: BotSettingsMapper = (botType, settings, context) => {
  const mapperOptions: Parameters<typeof mapBotSettingsToFormData>[2] = {
    bot: (context.bot as DCABot | null) ?? null,
  };

  if (context.debug !== undefined) {
    mapperOptions.debug = context.debug;
  }

  return mapBotSettingsToFormData(botType, settings, mapperOptions);
};

const normalizeBotVarsPaths = (vars: BotVars | null): BotVars | null => {
  if (!vars) {
    return null;
  }

  let mutated = false;

  const normalizedEntries = vars.paths.reduce<{
    paths: { path: VarBindingPath; variable: string }[];
    seen: Set<string>;
  }>(
    (acc, entry) => {
      const nextPath = entry.path;

      if (acc.seen.has(nextPath)) {
        mutated = true;
        return acc;
      }

      acc.seen.add(nextPath);
      acc.paths.push({ path: nextPath, variable: entry.variable });
      mutated = mutated || nextPath !== entry.path;
      return acc;
    },
    { paths: [], seen: new Set<string>() }
  );

  const dedupedPaths = normalizedEntries.paths;

  if (dedupedPaths.length === 0) {
    return null;
  }

  if (!mutated) {
    return vars;
  }

  const nextList = Array.from(
    new Set(dedupedPaths.map((entry) => entry.variable))
  );

  return {
    list: nextList,
    paths: dedupedPaths,
  };
};

/**
 * Fingerprint of everything the mapper reads: the settings payload, the bot's
 * variable bindings and its exchange identity. Runtime-only fields of a live
 * bot (stats, deals, status, profit) are not part of it.
 */
const hydrationVersionKey = (
  sourceKey: string,
  bot: unknown,
  botSettings: unknown
): string => {
  const b = (bot ?? {}) as {
    settings?: unknown;
    vars?: unknown;
    exchange?: unknown;
    exchangeUUID?: unknown;
    initialPrice?: unknown;
    pairSource?: unknown;
  };
  try {
    return `${sourceKey}|${JSON.stringify([
      botSettings ?? null,
      botSettings ? null : (b.settings ?? null),
      b.vars ?? null,
      b.exchange ?? null,
      b.exchangeUUID ?? null,
      b.initialPrice ?? null,
      b.pairSource ?? null,
    ])}`;
  } catch {
    // Unserialisable payload: never treat it as already hydrated.
    return `${sourceKey}|${Math.random()}`;
  }
};

export const useBotFormInitialization = (
  options: UseBotFormInitializationOptions
): void => {
  const { mode, bot, botSettings, mapper, debug, botType } = options;
  const skipHydrationRef = useRef(options.skipHydration === true);

  // Stable setters only — no store subscription, so this hook never
  // re-renders the form shell. `isDirty` is read from the store when the
  // effect runs (not a dependency: Save clears it before its refetch lands,
  // and re-running on that flip would re-map the OLD settings).
  const { setFormData, setErrors, setIsDirty, setIsLoading, setBotVars } =
    useBotFormContext();
  const store = useBotFormStoreApi();
  const lastHydratedSourceKeyRef = useRef<string>('');
  // Source + saved-settings fingerprint of the last hydration. A new `bot`
  // object whose saved settings did not change (live stats / deals / status
  // updates of a running bot) must not re-run the mapper and rewrite the form.
  const lastHydratedVersionRef = useRef<string>('');

  useEffect(() => {
    if (mode === 'create' || skipHydrationRef.current) {
      // Bindings in create mode come only from the provider's
      // `initialBotVars` (a clone's source bot); leave them in place.
      setIsLoading(false);
      return;
    }

    if (!bot && !botSettings) {
      return;
    }

    const settingsSource =
      botSettings ?? (bot as { settings?: unknown } | undefined)?.settings;

    if (!settingsSource) {
      return;
    }

    // A running bot's `bot` is replaced by a new object with the same data every
    // few seconds (persisted-store rehydrate, list refetch, `bot sends settings`
    // merges). Re-hydrating on each one spread the saved settings over the form
    // and cleared `isDirty`, so an unsaved edit snapped back mid-typing. Skip
    // when the user has unsaved edits and this is the source already hydrated.
    // The last segment still lets the full `botSettings` payload replace an
    // earlier hydrate from the list's `bot.settings`.
    const sourceBot = bot as
      { _id?: unknown; exchangeUUID?: unknown } | undefined;
    const sourceKey = `${mode}:${botType}:${String(
      sourceBot?._id ?? sourceBot?.exchangeUUID ?? 'unknown'
    )}:${botSettings ? 'settings' : 'bot'}`;

    if (
      store.getState().isDirty &&
      lastHydratedSourceKeyRef.current === sourceKey
    ) {
      setIsLoading(false);
      return;
    }

    const versionKey = hydrationVersionKey(sourceKey, bot, botSettings);
    if (lastHydratedVersionRef.current === versionKey) {
      setIsLoading(false);
      return;
    }

    try {
      const mapperFn = mapper ?? defaultMapper;
      const mapperContext: BotSettingsMapperContext = { bot };

      if (debug !== undefined) {
        mapperContext.debug = debug;
      }

      const mappingResult = mapperFn(botType, settingsSource, mapperContext);

      const resolvedVars =
        (botSettings as { vars?: BotVars | null } | undefined)?.vars ??
        (bot as { vars?: BotVars | null } | undefined)?.vars ??
        null;

      const normalizedVars = normalizeBotVarsPaths(resolvedVars);

      setFormData((previous) => {
        const nextFormState: BotFormData = {
          ...previous,
          ...mappingResult.formData,
        };

        // `pairPrecisionMap` is DERIVED from the live exchange pair lookup, not
        // from the bot's saved settings — the mappers can only seed it as `{}`.
        // Spreading that empty seed over the form state wiped a map the lookup
        // had already resolved whenever it won the race (a plain cache-warmth
        // coin flip), and the lookup's one-shot dedupe ref meant it was never
        // re-written: `createOrderGuard` then produced a guard with no
        // `decimals`/`min`, so every DCA order amount field fell back to 2
        // decimals and rendered a saved 0.00011 BTC order size as "0".
        // Keep whatever the lookup already resolved; the empty seed only wins
        // when there is nothing to keep.
        if (
          Object.keys(mappingResult.formData.pairPrecisionMap ?? {}).length ===
          0
        ) {
          nextFormState.pairPrecisionMap = previous.pairPrecisionMap;
        }
        // Same race for `userFee`: it comes from the account fee lookup, which
        // also dedupes per pair, and the mapper seeds it as `null`. A re-map
        // after the lookup resolved wiped the fee for good, and quick
        // backtests then ran at 0%.
        if (!mappingResult.formData.userFee) {
          nextFormState.userFee = previous.userFee;
        }

        // Spec 406: top-level on the bot, beside `vars`.
        nextFormState.pairSource =
          (botSettings as { pairSource?: BotPairSource | null } | undefined)
            ?.pairSource ??
          (bot as { pairSource?: BotPairSource | null } | undefined)
            ?.pairSource ??
          null;

        nextFormState.originalBot =
          nextFormState.type === BotTypesEnum.dca
            ? {
                type: BotTypesEnum.dca,
                settings: JSON.parse(JSON.stringify(nextFormState.dca)),
              }
            : nextFormState.type === BotTypesEnum.combo
              ? {
                  type: BotTypesEnum.combo,
                  settings: JSON.parse(JSON.stringify(nextFormState.combo)),
                }
              : nextFormState.type === BotTypesEnum.grid
                ? {
                    type: BotTypesEnum.grid,
                    settings: JSON.parse(JSON.stringify(nextFormState.grid)),
                  }
                : undefined;

        return nextFormState;
      });

      setBotVars(normalizedVars);
      lastHydratedSourceKeyRef.current = sourceKey;
      lastHydratedVersionRef.current = versionKey;

      setErrors({});
      setIsDirty(false);

      if (debug) {
        console.log('[useBotFormInitialization] Form data initialised', {
          mode,
        });
      }
    } catch (error) {
      if (debug) {
        console.error(
          '[useBotFormInitialization] Failed to map bot settings',
          error
        );
      }
    } finally {
      setIsLoading(false);
      if (!botSettings && !bot) {
        setBotVars(null);
      }
    }
  }, [
    mode,
    bot,
    botSettings,
    mapper,
    debug,
    setFormData,
    setErrors,
    setIsDirty,
    setIsLoading,
    setBotVars,
    botType,
    store,
  ]);
};
